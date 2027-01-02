import type { SupabaseClient } from '@supabase/supabase-js';
import { defaultRosterBillingPayload } from '@/lib/rosters/billing-sync';
import { isClosedClass } from '@/lib/classes/naming';
import { areSisterSchools, isSisterSchoolTransitionGrade } from '@/lib/schools/sister-school';
import { classifyStudentSessionStatus, getSessionBoundary } from '@/lib/academic/session-scope';
import { inferCanonicalEnrollmentTypeForClass } from '@/lib/academic/enrollment-type';
import { joinBeside, keepsHome } from '@/lib/programmes/join';
import { syncStudentAuthReadiness } from '@/lib/students/student-access-sync';

const SPECIALIZED_ENROLLMENT_TYPES = new Set([
  'bootcamp',
  'summer_school',
  'in_person',
  'online',
  'special',
  'independent',
]);

export function isSpecializedProgramRecord(
  enrollmentType?: string | null,
  nameOrSchool?: string | null,
): boolean {
  const et = String(enrollmentType ?? '').trim().toLowerCase();
  if (et && SPECIALIZED_ENROLLMENT_TYPES.has(et)) return true;
  const label = String(nameOrSchool ?? '').trim();
  if (!label) return false;
  return /\b(summer\s*school|bootcamp|coding\s*club|holiday|speciali[sz]ed|rillcod\s*academy)\b/i.test(label);
}

export type ReinstateActor = {
  /** Empty when the system moves a learner by itself. */
  id: string | null;
  role: string;
};

export type ReinstateToClassOptions = {
  studentId: string;
  classId: string;
  actor: ReinstateActor;
  /** Optional grade to stamp on the student (bulk-register row grade). */
  grade?: string | null;
  classArm?: string | null;
  /** Set when this move is a promotion, so the learner is not moved up twice in one session. */
  promotion?: { session: string; fromGrade: string };
  /**
   * When true, take the student immediately -- no transfer request, no destination-owner
   * check, with no active-under-another-teacher block. Used by paste-name claim (and admins).
   */
  forceCrossTeacher?: boolean;
};

export type ReinstateToClassResult =
  | {
      ok: true;
      studentId: string;
      fullName: string;
      email: string;
      fromClassId: string | null;
      toClassId: string;
      toClassName: string;
      ownerTeacherId: string | null;
      reportsTransferred: number;
      wasWithdrawn: boolean;
      /** They joined a programme and kept their own class. */
      besideHome?: boolean;
    }
  | {
      ok: false;
      error: string;
      code: 'NOT_FOUND' | 'SCHOOL' | 'CAPACITY' | 'OTHER_TEACHER' | 'FORBIDDEN' | 'UPDATE';
    };

async function upsertRoster(
  admin: SupabaseClient,
  cls: { id: string; term_id?: string | null; school_id?: string | null; program_id?: string | null },
  studentId: string,
  status: 'active' | 'withdrawn',
  actorId: string | null,
) {
  let lookup = (admin as any)
    .from('class_term_rosters')
    .select('id')
    .eq('class_id', cls.id)
    .eq('student_id', studentId)
    .limit(1);
  lookup = cls.term_id ? lookup.eq('term_id', cls.term_id) : lookup.is('term_id', null);
  const { data: existing, error: lookupErr } = await lookup.maybeSingle();
  if (lookupErr?.code === '42P01') return;
  if (lookupErr) {
    throw new Error(`The class register could not be read: ${lookupErr.message}`);
  }

  const active = status === 'active';
  const billingPayload = active ? await defaultRosterBillingPayload(admin as any, cls) : {};
  const payload = {
    class_id: cls.id,
    student_id: studentId,
    term_id: cls.term_id ?? null,
    school_id: cls.school_id ?? null,
    program_id: cls.program_id ?? null,
    status,
    ended_at: active ? null : new Date().toISOString(),
    reinstated_at: active ? new Date().toISOString() : null,
    ...billingPayload,
    updated_by: actorId,
  };

  const { error } = existing?.id
    ? await (admin as any).from('class_term_rosters').update(payload).eq('id', existing.id)
    : await (admin as any).from('class_term_rosters').insert({
        ...payload,
        started_at: new Date().toISOString(),
        created_by: actorId,
      });
  // A learner moved on their account but not on the register would be in two places at once.
  if (error && error.code !== '42P01') throw new Error(`The class register was not saved: ${error.message}`);
}

async function besidePrograms(admin: SupabaseClient, studentId: string): Promise<string[]> {
  const { data } = await (admin as any).from('class_term_rosters')
    .select('program_id, classes!inner(program_id, academic_offerings!inner(enrollment_type))')
    .eq('student_id', studentId).eq('status', 'active').in('classes.academic_offerings.enrollment_type', ['special', 'online']);
  return [...new Set((data ?? []).map((row: any) => row.program_id ?? row.classes?.program_id).filter(Boolean))] as string[];
}

export async function resyncClassCount(admin: SupabaseClient, classId: string) {
  const { data } = await (admin as any).rpc('active_class_student_count', { p_class_id: classId });
  await admin.from('classes').update({ current_students: Number(data ?? 0) }).eq('id', classId);
}

/**
 * Move an existing student (often withdrawn) into a destination class, keeping the same
 * portal account + records, while assigning current class ownership:
 * - portal_users.primary_teacher_id
 * - class_term_rosters active on dest / withdrawn on previous class
 */
/** Doing it again is safe, so a register that could not be saved is tried once more and then said plainly. */
export async function reinstateStudentToClass(admin: SupabaseClient, opts: ReinstateToClassOptions): Promise<ReinstateToClassResult> {
  try {
    return await placeInClass(admin, opts);
  } catch (first) {
    console.warn('[reinstate] trying again', (first as Error).message);
    try { return await placeInClass(admin, opts); } catch (cause) { return { ok: false, code: 'UPDATE', error: (cause as Error).message }; }
  }
}

async function placeInClass(
  admin: SupabaseClient,
  opts: ReinstateToClassOptions,
): Promise<ReinstateToClassResult> {
  const { studentId, classId, actor, grade, classArm } = opts;
  // Direct claim / admin: bypass every ownership + transfer gate.
  const force = opts.forceCrossTeacher === true || actor.role === 'admin';

  const [{ data: student }, { data: cls }] = await Promise.all([
    admin
      .from('portal_users')
      .select('id, full_name, email, role, school_id, school_name, enrollment_type, grade, section_class, class_id, primary_teacher_id, is_deleted, is_active, created_at, metadata, classes:class_id(qa_grade_key, name)')
      .eq('id', studentId)
      .maybeSingle(),
    admin
      .from('classes')
      .select('id, name, status, school_id, program_id, current_course_id, term_id, teacher_id, max_students, qa_grade_key, qa_grade_band, academic_offerings(enrollment_type)')
      .eq('id', classId)
      .maybeSingle(),
  ]);

  if (!student || student.role !== 'student' || student.is_deleted) {
    return { ok: false, code: 'NOT_FOUND', error: 'Student account not found or deleted.' };
  }
  if (!cls) {
    return { ok: false, code: 'NOT_FOUND', error: 'Destination class not found.' };
  }
  if (isClosedClass(cls as { status?: string | null })) {
    return { ok: false, code: 'NOT_FOUND', error: `"${cls.name}" is closed. Choose an open class.` };
  }

  const destEnrollmentType = Array.isArray((cls as any).academic_offerings)
    ? (cls as any).academic_offerings[0]?.enrollment_type
    : (cls as any).academic_offerings?.enrollment_type;
  const studentClassName = Array.isArray((student as any).classes)
    ? (student as any).classes[0]?.name
    : (student as any).classes?.name;
  const isSpecializedStudent = isSpecializedProgramRecord((student as any).enrollment_type, student.school_name)
    || isSpecializedProgramRecord(null, studentClassName);
  const isSpecializedDest = isSpecializedProgramRecord(destEnrollmentType, cls.name);

  // School boundary -- force claim still requires same school (by id or name),
  // EXCEPT:
  // 1. Unified Student Identity: students from specialized programs (Summer School, Bootcamp,
  //    Coding Club, Online/Independent) can seamlessly join their Regular School class (and
  //    vice versa) on the SAME account without creating duplicate accounts.
  // 2. Sister schools (e.g. "Quincy Academy" -> "Quincy Secondary") for Basic 5 / Basic 6.
  if (cls.school_id && student.school_id && student.school_id !== cls.school_id) {
    const [{ data: destSchool }, { data: srcSchool }] = await Promise.all([
      admin.from('schools').select('name').eq('id', cls.school_id).maybeSingle(),
      admin.from('schools').select('name').eq('id', student.school_id).maybeSingle(),
    ]);
    const destName = (destSchool?.name ?? '').trim();
    const srcName = (srcSchool?.name ?? student.school_name ?? '').trim();
    const sameByName = Boolean(destName && srcName && destName.toLowerCase() === srcName.toLowerCase());
    const studentClassGradeKey = Array.isArray((student as any).classes)
      ? (student as any).classes[0]?.qa_grade_key
      : (student as any).classes?.qa_grade_key;
    const sisterTransitionOk =
      areSisterSchools(destName, srcName)
      && isSisterSchoolTransitionGrade((student as any).grade, studentClassGradeKey, (student as any).section_class);
    const specializedUnityOk =
      isSpecializedStudent
      || isSpecializedDest
      || isSpecializedProgramRecord(null, srcName)
      || isSpecializedProgramRecord(null, destName)
      || actor.role === 'admin';

    if (!sameByName && !sisterTransitionOk && !specializedUnityOk) {
      return {
        ok: false,
        code: 'SCHOOL',
        error: areSisterSchools(destName, srcName)
          ? `"${student.full_name}" is from sister school "${srcName}", but only Basic 5 and Basic 6 students can transition across sister schools.`
          : `"${student.full_name}" belongs to a different school and cannot join this class.`,
      };
    }
  }

  // Destination ownership: teachers normally may only manage their own class.
  // forceCrossTeacher / admin: any authorised staff may claim directly.
  if (
    !force
    && actor.role === 'teacher'
    && cls.teacher_id
    && cls.teacher_id !== actor.id
  ) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      error: 'Only the primary owner of this class can reinstate students into it.',
    };
  }

  const prevClassId = student.class_id ?? null;
  // Programmes and online classes a learner attends beside their class are left alone when the class changes.
  const kept = await besidePrograms(admin, studentId);
  let wasWithdrawn = false;
  let prevOwnerTeacherId: string | null = null;

  if (prevClassId && prevClassId !== classId) {
    const { data: prevClass } = await admin
      .from('classes')
      .select('id, teacher_id')
      .eq('id', prevClassId)
      .maybeSingle();
    prevOwnerTeacherId = prevClass?.teacher_id ?? student.primary_teacher_id ?? null;

    const { data: prevRoster } = await (admin as any)
      .from('class_term_rosters')
      .select('id, status, term_id, started_at, reinstated_at')
      .eq('class_id', prevClassId)
      .eq('student_id', studentId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    // Missing roster while class_id is set -> treat as still active (same as enroll PUT).
    const prevStatus = ((prevRoster as { status?: string } | null)?.status ?? 'active').toLowerCase();
    wasWithdrawn = prevStatus !== 'active';

    // Prior-session unconfirmed carryover students (e.g. last session's 3rd term) may be
    // adopted directly by their new-session teacher without a blocking transfer request.
    // Transfer approval is strictly reserved for students already confirmed in another
    // teacher's class for the current session.
    const prevSessionStatus = classifyStudentSessionStatus(
      {
        is_active: student.is_active,
        created_at: (student as any).created_at ?? null,
        metadata: (student as any).metadata ?? null,
      },
      prevRoster
        ? {
            status: (prevRoster as any).status,
            term_id: (prevRoster as any).term_id ?? null,
            started_at: (prevRoster as any).reinstated_at ?? (prevRoster as any).started_at ?? null,
          }
        : null,
      { canonicalTermId: cls.term_id ?? null, classEnrollmentType: destEnrollmentType ?? null },
    );
    const isConfirmedInOtherTeacherCurrentSession = prevSessionStatus === 'confirmed_current';

    // Active & confirmed under another teacher -> block unless force/admin (direct claim bypasses this).
    if (
      !force
      && actor.role === 'teacher'
      && prevOwnerTeacherId
      && prevOwnerTeacherId !== actor.id
      && prevStatus === 'active'
      && isConfirmedInOtherTeacherCurrentSession
    ) {
      return {
        ok: false,
        code: 'OTHER_TEACHER',
        error: `"${student.full_name}" is already confirmed in another teacher's current-session class. Send a transfer request, or ask an admin to move them.`,
      };
    }
  } else if (prevClassId === classId) {
    const { data: sameRoster } = await (admin as any)
      .from('class_term_rosters')
      .select('status')
      .eq('class_id', classId)
      .eq('student_id', studentId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    const sameStatus = ((sameRoster as { status?: string } | null)?.status ?? 'active').toLowerCase();
    wasWithdrawn = sameStatus !== 'active' || student.is_active === false;
  } else if (!prevClassId && student.primary_teacher_id && student.primary_teacher_id !== actor.id && !force && actor.role === 'teacher') {
    // Owned by another teacher but not currently on a class -- still require force/admin.
    return {
      ok: false,
      code: 'OTHER_TEACHER',
      error: `"${student.full_name}" is owned by another teacher. Send a transfer request, or use paste-name claim / ask an admin.`,
    };
  }

  // Capacity (skip if already on this class)
  if (prevClassId !== classId && cls.max_students != null && cls.max_students > 0) {
    const { data: activeCount } = await (admin as any).rpc('active_class_student_count', { p_class_id: classId });
    const count = Number(activeCount ?? 0);
    if ((count ?? 0) >= cls.max_students) {
      return {
        ok: false,
        code: 'CAPACITY',
        error: `Class "${cls.name}" is full (${count}/${cls.max_students}).`,
      };
    }
  }

  // Joining a programme never takes a learner out of the class they have.
  if (prevClassId !== classId && await keepsHome(admin, studentId, classId)) {
    try {
      await joinBeside(admin, studentId, classId, actor.id);
    } catch (cause) {
      return { ok: false, code: 'UPDATE', error: `"${student.full_name}" could not be added: ${(cause as Error).message}` };
    }
    return {
      ok: true, studentId, fullName: student.full_name, email: student.email ?? '', fromClassId: prevClassId, toClassId: classId, toClassName: cls.name,
      ownerTeacherId: student.primary_teacher_id ?? null, reportsTransferred: 0, wasWithdrawn: false, besideHome: true,
    };
  }

  // Full ownership always lands on the destination class owner.
  // If the class has no teacher assigned yet, the claiming teacher becomes the owner.
  const ownerTeacherId = cls.teacher_id ?? (actor.role === 'teacher' ? actor.id : null);

  // When force-claiming into an unowned class as a teacher, also stamp the class owner
  // so subsequent ownership checks stay coherent.
  if (force && actor.role === 'teacher' && !cls.teacher_id) {
    await admin
      .from('classes')
      .update({ teacher_id: actor.id, updated_at: new Date().toISOString() })
      .eq('id', classId)
      .is('teacher_id', null);
  }

  const effectiveOwnerId = ownerTeacherId ?? (force && actor.role === 'teacher' ? actor.id : null);

  const resolvedGrade =
    grade?.trim()
    || ((cls as any).qa_grade_key && !String((cls as any).qa_grade_key).includes('-')
      ? String((cls as any).qa_grade_key).trim()
      : null);

  const nowIso = new Date().toISOString();
  const existingMeta = (student as any).metadata && typeof (student as any).metadata === 'object' && !Array.isArray((student as any).metadata)
    ? ((student as any).metadata as Record<string, unknown>)
    : {};
  const targetEnrollmentType = inferCanonicalEnrollmentTypeForClass({
    offeringEnrollmentType: destEnrollmentType,
    className: cls.name,
    schoolId: cls.school_id ?? student.school_id,
    schoolName: student.school_name,
    fallbackEnrollmentType: (student as any).enrollment_type,
  });

  const portalUpdate: Record<string, unknown> = {
    class_id: classId,
    section_class: cls.name,
    school_id: cls.school_id ?? student.school_id,
    enrollment_type: targetEnrollmentType,
    metadata: {
      ...existingMeta,
      confirmed_session: getSessionBoundary().periodLabel,
      confirmed_at: nowIso,
      ...(opts.promotion ? {
        promoted_session: opts.promotion.session,
        promoted_from_grade: opts.promotion.fromGrade,
        promoted_at: nowIso,
        // Read by every "is this learner in the new session" check.
        rollover_session: opts.promotion.session,
      } : {}),
    },
    updated_at: nowIso,
    is_active: true,
  };
  // Always stamp ownership on force claim / when we know the destination owner.
  if (effectiveOwnerId) portalUpdate.primary_teacher_id = effectiveOwnerId;
  if (resolvedGrade) portalUpdate.grade = resolvedGrade;
  if (classArm?.trim()) portalUpdate.class_arm = classArm.trim().toUpperCase();
  if (cls.school_id) {
    const { data: school } = await admin.from('schools').select('name').eq('id', cls.school_id).maybeSingle();
    if (school?.name) portalUpdate.school_name = school.name;
  }

  const { error: portalErr } = await admin
    .from('portal_users')
    .update(portalUpdate)
    .eq('id', studentId)
    .eq('role', 'student');
  if (portalErr) {
    return { ok: false, code: 'UPDATE', error: `Failed to move student: ${portalErr.message}` };
  }

  const registryUpdate: Record<string, unknown> = {
    school_id: (portalUpdate.school_id as string) ?? cls.school_id,
    school_name: (portalUpdate.school_name as string) ?? null,
    section: cls.name,
    current_class: cls.name,
    updated_at: new Date().toISOString(),
    is_active: true,
    status: 'approved',
  };
  if (resolvedGrade) {
    registryUpdate.grade = resolvedGrade;
    registryUpdate.grade_level = resolvedGrade;
  }
  const { data: updatedByUid, error: registryErr } = await admin
    .from('students')
    .update(registryUpdate)
    .eq('user_id', studentId)
    .select('id');
  if (registryErr) {
    console.warn('[reinstate] registry sync failed', registryErr);
  } else if ((!updatedByUid || updatedByUid.length === 0) && student.email) {
    // Fallback for consent-form / legacy student rows that were created before user_id was linked
    await admin
      .from('students')
      .update({ ...registryUpdate, user_id: studentId })
      .ilike('email', student.email.trim());
  }

  // Withdraw previous class roster ONLY when switching between classes in the same school/pathway.
  // When unifying a Summer School / Specialized Program student into a Regular School class
  // (or vice versa), preserve their specialized program membership rather than withdrawing them.
  if (prevClassId && prevClassId !== classId) {
    const { data: prevCls } = await admin
      .from('classes')
      .select('id, name, term_id, school_id, program_id')
      .eq('id', prevClassId)
      .maybeSingle();
    if (prevCls) {
      const crossingSpecializedBoundary =
        isSpecializedStudent
        || isSpecializedDest
        || isSpecializedProgramRecord(null, (prevCls as any).name);
      if (!crossingSpecializedBoundary) {
        await upsertRoster(admin, prevCls as any, studentId, 'withdrawn', actor.id);
        // Automatically withdraw ALL earlier/other non-specialized active regular-class
        // roster rows for this student so a learner can never hold two active regular classes.
        const { data: otherActiveRosters } = await (admin as any)
          .from('class_term_rosters')
          .select('id, class_id, classes:class_id(name, academic_offerings(enrollment_type))')
          .eq('student_id', studentId)
          .neq('class_id', classId)
          .eq('status', 'active');
        const toWithdrawIds = (otherActiveRosters ?? [])
          .filter((r: any) => !isSpecializedProgramRecord([r?.classes?.academic_offerings].flat()[0]?.enrollment_type, r?.classes?.name))
          .map((r: any) => r.id)
          .filter(Boolean);
        if (toWithdrawIds.length > 0) {
          await (admin as any)
            .from('class_term_rosters')
            .update({
              status: 'withdrawn',
              ended_at: new Date().toISOString(),
              updated_by: actor.id,
            })
            .in('id', toWithdrawIds);
        }
        // Automatically complete all stale other-programme enrollments when placing a
        // regular-school student so prior-programme exams/assignments never bleed.
        if (cls.program_id) {
          await admin
            .from('enrollments')
            .update({ status: 'completed', updated_at: new Date().toISOString() })
            .eq('user_id', studentId)
            .not('program_id', 'in', `(${[cls.program_id, ...kept].join(',')})`)
            .in('status', ['active', 'enrolled', 'approved']);
        }
      }
    }
  }

  let effectiveProgramId: string | null = cls.program_id ?? null;
  if (!effectiveProgramId && (cls as any).current_course_id) {
    const { data: courseRow } = await admin
      .from('courses')
      .select('program_id')
      .eq('id', (cls as any).current_course_id)
      .maybeSingle();
    effectiveProgramId = courseRow?.program_id ?? null;
  }

  await upsertRoster(admin, { ...(cls as any), program_id: effectiveProgramId }, studentId, 'active', actor.id);

  // Programme enrollment — ensure destination programme is active, and when moving within
  // regular school classes, complete any stale other-programme enrollments so prior programmes
  // (e.g. Young Innovators after moving into JSS 1 Teen Developers) never bleed into rosters/exams.
  if (effectiveProgramId) {
    if (!isSpecializedStudent && !isSpecializedDest) {
      await admin
        .from('enrollments')
        .update({ status: 'completed', updated_at: new Date().toISOString() })
        .eq('user_id', studentId)
        .not('program_id', 'in', `(${[effectiveProgramId, ...kept].join(',')})`)
        .in('status', ['active', 'enrolled', 'approved']);
    }
    const { data: existing } = await admin
      .from('enrollments')
      .select('id, status')
      .eq('user_id', studentId)
      .eq('program_id', effectiveProgramId)
      .maybeSingle();
    if (!existing) {
      await admin.from('enrollments').insert({
        user_id: studentId,
        program_id: effectiveProgramId,
        role: 'student',
        status: 'active',
      });
    } else if (existing.status !== 'active') {
      await admin
        .from('enrollments')
        .update({ status: 'active', updated_at: new Date().toISOString() })
        .eq('id', existing.id);
    }
  }

  // Ensure Supabase Auth login readiness so adopted/old accounts never block on exam day.
  await syncStudentAuthReadiness(admin, [
    {
      id: studentId,
      full_name: student.full_name,
      email: student.email ?? null,
      school_id: (portalUpdate.school_id as string) ?? cls.school_id ?? null,
      school_name: (portalUpdate.school_name as string) ?? student.school_name ?? null,
      section_class: cls.name,
    },
  ]).catch(() => {});
  // Class moves never rewrite historical or manually entered report authorship.
  const reportsTransferred = 0;

  // Direct claim supersedes any pending transfer paperwork for this student.
  if (force) {
    try {
      await (admin as any)
        .from('student_transfer_requests')
        .update({
          status: 'cancelled',
          decision_note: 'Superseded by direct class claim',
          decided_by: actor.id,
          decided_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('student_id', studentId)
        .eq('status', 'pending');
    } catch (e) {
      console.warn('[reinstate] pending transfer cancel failed', e);
    }
  }

  await resyncClassCount(admin, classId);
  if (prevClassId && prevClassId !== classId) {
    await resyncClassCount(admin, prevClassId);
  }

  // A learner already sitting in this class was not moved, so nothing is written down.
  const moved = prevClassId !== classId || wasWithdrawn || Boolean(prevOwnerTeacherId && prevOwnerTeacherId !== effectiveOwnerId);
  if (moved) await admin.from('audit_logs').insert({
    user_id: actor.id,
    actor_id: actor.id,
    action: force ? 'student_direct_claimed_to_class' : 'student_reinstated_to_class',
    table_name: 'portal_users',
    record_id: studentId,
    new_values: {
      student_name: student.full_name,
      school_id: cls.school_id,
      from_class_id: prevClassId,
      to_class_id: classId,
      to_class_name: cls.name,
      owner_teacher_id: effectiveOwnerId,
      reports_transferred: reportsTransferred,
      was_withdrawn: wasWithdrawn,
      primary_teacher_id: effectiveOwnerId,
      force_cross_teacher: force,
      previous_owner_teacher_id: prevOwnerTeacherId,
    },
  });

  return {
    ok: true,
    studentId,
    fullName: student.full_name,
    email: student.email ?? '',
    fromClassId: prevClassId,
    toClassId: classId,
    toClassName: cls.name,
    ownerTeacherId: effectiveOwnerId,
    reportsTransferred,
    wasWithdrawn,
  };
}
