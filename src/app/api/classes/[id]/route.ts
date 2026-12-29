import { carryClassOffering } from '@/lib/reports/class-offering';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { NextRequest, NextResponse } from 'next/server';
import { logAudit } from '@/lib/audit/log';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { bandForGrade, buildClassName, cleanClassName, isSameClassName } from '@/lib/classes/naming';
import { deleteRebuildableClass } from '@/lib/operations/delete-rebuildable-class';
import {
  classifyStudentSessionStatus,
  getSessionBoundary,
  shouldReplaceRosterRow,
} from '@/lib/academic/session-scope';

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

type Caller = { role: string; id: string; school_id: string | null };

async function getCaller(): Promise<Caller | null> {
  const supabase = await createServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  const { data: caller } = await adminClient()
    .from('portal_users')
    .select('role, id, school_id')
    .eq('id', user.id)
    .single();
  if (!caller || !['admin', 'teacher', 'school'].includes(caller.role)) return null;
  return caller as Caller;
}

async function teacherCanOwnSchool(teacherId: string, schoolId: string): Promise<boolean> {
  const admin = adminClient();
  const { data: teacher } = await admin.from('portal_users')
    .select('id, role, school_id, is_active, is_deleted').eq('id', teacherId).maybeSingle();
  if (!teacher || teacher.role !== 'teacher' || teacher.is_active === false || teacher.is_deleted === true) return false;
  if (teacher.school_id === schoolId) return true;
  const { data: assignment } = await admin.from('teacher_schools').select('teacher_id')
    .eq('teacher_id', teacherId).eq('school_id', schoolId).maybeSingle();
  return Boolean(assignment);
}
/**
 * Returns true when the caller can manage (write/delete) the given class.
 * - admin:  always
 * - teacher: assigned to the class's school via teacher_schools OR primary school_id
 * - school:  class belongs to their school
 */
async function callerCanManageClass(
  caller: Caller,
  classSchoolId: string | null,
  classTeacherId?: string | null,
): Promise<boolean> {
  if (caller.role === 'admin') return true;
  if (caller.role === 'teacher' && classTeacherId && caller.id === classTeacherId) return true;
  if (!classSchoolId) {
    // Class has no school — only admin or the assigned class teacher can manage it
    return false;
  }
  if (caller.role === 'school') {
    return caller.school_id === classSchoolId;
  }
  if (caller.role === 'teacher') {
    if (caller.school_id === classSchoolId) return true;
    const { data: ts } = await adminClient()
      .from('teacher_schools')
      .select('school_id')
      .eq('teacher_id', caller.id)
      .eq('school_id', classSchoolId)
      .maybeSingle();
    return !!ts;
  }
  return false;
}

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/classes/[id]
// Fetch a single class with related data.
// Access: admin (any), teacher (any in their school(s)), school (own school only)
// ─────────────────────────────────────────────────────────────────────────────
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const caller = await getCaller();
  if (!caller) return NextResponse.json({ error: 'Staff access required' }, { status: 403 });

  const { id } = await context.params;
  const admin = adminClient();

  // Fetch the class first so we can do a pre-query school check
  const { data, error } = await admin
    .from('classes')
    .select('*, programs(id, name, difficulty_level), portal_users!classes_teacher_id_fkey(id, full_name), schools(id, name, programme_standing, exam_capture, test_capture), academic_terms(id, academic_year, term_label, term_number), academic_offerings(id, title, enrollment_type, pathway, programme_id), academic_offering_periods(id, label, sequence_number, starts_on, ends_on)')
    .eq('id', id)
    .maybeSingle();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Class not found' }, { status: 404 });

  // ── Access guard ──────────────────────────────────────────────────────────
  if (caller.role !== 'admin') {
    const classSchoolId = (data as any).school_id ?? null;
    const canAccess = await callerCanManageClass(caller, classSchoolId, (data as any).teacher_id ?? null);
    if (!canAccess) {
      return NextResponse.json({ error: 'Access denied: class is outside your school scope' }, { status: 403 });
    }
  }

  // Enrich with confirmed_students and unconfirmed_students so the class header
  // and Students tab card show accurate counts immediately even before the full
  // roster tab is opened.
  const boundary = getSessionBoundary();
  const [stuRes, rosterRes, termRes] = await Promise.all([
    admin
      .from('portal_users')
      .select('id, is_active, created_at, metadata, enrollment_type')
      .eq('class_id', id)
      .eq('role', 'student')
      .neq('is_active', false)
      .neq('is_deleted', true),
    allRows((admin as any)
      .from('class_term_rosters')
      .select('student_id, class_id, status, term_id, started_at, ended_at, reinstated_at')
      .eq('class_id', id)),
    admin
      .from('academic_terms')
      .select('id, academic_year, term_label, term_number')
      .eq('term_label', boundary.termLabel)
      .eq('academic_year', boundary.periodLabel)
      .maybeSingle(),
  ]);

  const canonicalTerm = (termRes.data as { id?: string; academic_year?: string; term_label?: string; term_number?: number } | null) ?? null;
  const canonicalTermId = canonicalTerm?.id ?? null;
  const classEnrollmentType = (data as any)?.academic_offerings?.enrollment_type ?? null;
  const isTermlyClass = !classEnrollmentType || classEnrollmentType === 'school' || classEnrollmentType === 'online';
  const existingTerm = (data as any)?.academic_terms as { id?: string; academic_year?: string; term_label?: string } | null;
  const termIsStale = Boolean(
    isTermlyClass
    && (data as any)?.status !== 'completed'
    && canonicalTermId
    && (
      !existingTerm
      || existingTerm.academic_year !== boundary.periodLabel
      || existingTerm.term_label !== boundary.termLabel
    ),
  );
  if (termIsStale && canonicalTermId) {
    // Self-heal stale Third Term term_id on active school classes so headers, rosters, and enrollments align to the live term.
    void admin
      .from('classes')
      .update({ term_id: canonicalTermId })
      .eq('id', id)
      .then(() => {}, () => {});
  }
  const rosterByStudent = new Map<string, any>();
  for (const r of (rosterRes.data ?? []) as any[]) {
    if (!r?.student_id) continue;
    const prev = rosterByStudent.get(r.student_id);
    if (shouldReplaceRosterRow(prev, r, id)) {
      rosterByStudent.set(r.student_id, r);
    }
  }

  let confirmedStudents = 0;
  let unconfirmedStudents = 0;
  for (const s of (stuRes.data ?? []) as any[]) {
    const ar = rosterByStudent.get(s.id) ?? null;
    const status = classifyStudentSessionStatus(
      s,
      ar
        ? {
            status: ar.status ?? null,
            term_id: ar.term_id ?? null,
            started_at: ar.reinstated_at ?? ar.started_at ?? null,
          }
        : null,
      { canonicalTermId, boundary, classEnrollmentType },
    );
    if (status === 'confirmed_current') confirmedStudents += 1;
    else if (status === 'carryover_unconfirmed') unconfirmedStudents += 1;
  }

  return NextResponse.json({
    data: {
      ...data,
      academic_terms: termIsStale && canonicalTerm ? canonicalTerm : (data as any).academic_terms,
      term_id: termIsStale && canonicalTermId ? canonicalTermId : (data as any).term_id,
      current_students: confirmedStudents,
      confirmed_students: confirmedStudents,
      unconfirmed_students: unconfirmedStudents,
    },
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// PATCH /api/classes/[id]
// Update class fields. Caller must have school access to the class.
// ─────────────────────────────────────────────────────────────────────────────
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const caller = await getCaller();
  if (!caller) return NextResponse.json({ error: 'Staff access required' }, { status: 403 });

  // school role cannot mutate classes directly (read-only for them)
  if (caller.role === 'school') {
    return NextResponse.json({ error: 'School accounts cannot edit class records directly' }, { status: 403 });
  }

  const { id } = await context.params;
  const admin = adminClient();

  // Fetch the class to check school access
  const { data: cls } = await admin
    .from('classes')
    .select('school_id, name, teacher_id, program_id, current_course_id, term_id')
    .eq('id', id)
    .maybeSingle();

  if (!cls) return NextResponse.json({ error: 'Class not found' }, { status: 404 });

  const canManage = await callerCanManageClass(caller, cls.school_id ?? null, cls.teacher_id ?? null);
  if (!canManage) {
    return NextResponse.json(
      { error: 'Access denied: you are not assigned to the school this class belongs to' },
      { status: 403 },
    );
  }

  const body = await request.json();
  if (('teacher_id' in body && body.teacher_id !== cls.teacher_id && typeof body.teacher_id !== 'string') || ('school_id' in body && body.school_id !== cls.school_id && typeof body.school_id !== 'string')) {
    return NextResponse.json({ error: 'Class school and primary owner cannot be cleared' }, { status: 400 });
  }
  if ('teacher_id' in body && body.teacher_id && body.teacher_id !== cls.teacher_id && caller.role !== 'admin') {
    return NextResponse.json({ error: 'Only an admin can transfer primary class ownership' }, { status: 403 });
  }
  const effectiveSchoolId = typeof body.school_id === 'string' && body.school_id ? body.school_id : cls.school_id;
  const effectiveTeacherId = typeof body.teacher_id === 'string' && body.teacher_id ? body.teacher_id : cls.teacher_id;
  if (!effectiveTeacherId) {
    return NextResponse.json({ error: 'Every class requires a primary teacher owner' }, { status: 400 });
  }
  if (effectiveSchoolId && (('teacher_id' in body && body.teacher_id !== cls.teacher_id) || ('school_id' in body && body.school_id !== cls.school_id)) && !(await teacherCanOwnSchool(effectiveTeacherId, effectiveSchoolId))) {
    return NextResponse.json({ error: 'Class owner must be an active teacher assigned to the selected school' }, { status: 400 });
  }

  // ── Field whitelist — current_students excluded (managed by enroll route only) ──
  const allowed: Record<string, unknown> = {};
  const allowedFields = [
    'name', 'description', 'program_id', 'teacher_id', 'current_course_id',
    'max_students', 'status', 'schedule', 'start_date', 'end_date', 'term_id',
    'qa_grade_key', 'qa_grade_mode', 'qa_grade_band', 'qa_track_hint', 'qa_spine_lane',
  ];

  // school_id: only admin can reassign a class to a different school
  if (caller.role === 'admin' && 'school_id' in body) {
    allowed.school_id = body.school_id ?? null;
  }

  for (const f of allowedFields) {
    if (f in body) allowed[f] = body[f] ?? null;
  }

  const effectiveProgramId = typeof allowed.program_id === 'string' ? allowed.program_id : cls.program_id;
  if (typeof body.grade === 'string' && body.grade.trim()) {
    const granularity = body.band_granularity === 'single' ? 'single' : 'fixed';
    const band = bandForGrade(body.grade, granularity);
    if (!band) return NextResponse.json({ error: 'Choose a valid class grade or range.' }, { status: 400 });
    const [{ data: school }, { data: programme }] = await Promise.all([
      admin.from('schools').select('name').eq('id', effectiveSchoolId).maybeSingle(),
      admin.from('programs').select('name').eq('id', effectiveProgramId).maybeSingle(),
    ]);
    if (!programme?.name) return NextResponse.json({ error: 'The class programme is required before changing its range.' }, { status: 400 });
    allowed.band_lvl = band.lvl;
    allowed.band_low = band.low;
    allowed.band_high = band.high;
    allowed.qa_grade_band = band.label;
    allowed.name = buildClassName({
      schoolName: school?.name || '',
      programme: programme.name,
      range: band.label,
      online: false,
    });
  }

  const effectiveCourseId = 'current_course_id' in allowed
    ? (typeof allowed.current_course_id === 'string' ? allowed.current_course_id : null)
    : cls.current_course_id;
  if (effectiveCourseId) {
    const { data: selectedCourse } = await admin
      .from('courses')
      .select('id, program_id')
      .eq('id', effectiveCourseId)
      .maybeSingle();
    if (!selectedCourse || selectedCourse.program_id !== effectiveProgramId) {
      if ('current_course_id' in body) {
        return NextResponse.json({ error: 'The selected course does not belong to this programme.' }, { status: 400 });
      }
      // Programme changed without an explicit replacement course.
      allowed.current_course_id = null;
    }
  }
  if (typeof allowed.name === 'string') {
    allowed.name = cleanClassName(allowed.name);
  }
  allowed.updated_at = new Date().toISOString();

  // If the class name changed, update section_class on all enrolled students
  const newName: string | null = typeof allowed.name === 'string' ? allowed.name : null;
  const nameChanged = !!newName && newName !== cls.name;

  // A rename must not create a second class with the same name in the same term.
  const nameSchoolId = (allowed.school_id ?? (cls as any).school_id) as string | null;
  if (nameChanged && nameSchoolId && !isSameClassName(newName, cls.name)) {
    const nameTermId = ('term_id' in allowed ? allowed.term_id : (cls as any).term_id) as string | null;
    const siblings = admin.from('classes').select('id, name').eq('school_id', nameSchoolId).neq('id', id);
    const { data: others } = await (nameTermId ? siblings.eq('term_id', nameTermId) : siblings.is('term_id', null));
    if ((others ?? []).some((row) => isSameClassName(row.name, newName))) {
      return NextResponse.json({ error: `This school already has a class named "${newName}" in this term.` }, { status: 409 });
    }
  }

  const { error } = await admin
    .from('classes')
    .update(allowed)
    .eq('id', id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // The database notes the change by itself. This adds who made it.
  if ('teacher_id' in allowed && allowed.teacher_id !== cls.teacher_id) {
    await logAudit(admin, { actorId: caller.id, action: 'class.teacher_changed', resourceType: 'class', resourceId: id, tableName: 'classes', oldValues: { name: cls.name, teacher_id: cls.teacher_id }, newValues: { name: newName ?? cls.name, teacher_id: allowed.teacher_id } });
  }

  // The learners follow their class to its new teacher, or a later move of one of them would be refused.
  if (typeof allowed.teacher_id === 'string' && allowed.teacher_id !== cls.teacher_id) {
    const { error: notMoved } = await admin.from('portal_users').update({ primary_teacher_id: allowed.teacher_id }).eq('class_id', id).eq('role', 'student');
    if (notMoved) return NextResponse.json({ error: 'The teacher was changed, but the learners were not moved to them. Please save again.' }, { status: 500 });
  }

  // Keep section_class in sync if name was renamed
  if (nameChanged) {
    await admin
      .from('portal_users')
      .update({ section_class: newName })
      .eq('class_id', id)
      .eq('role', 'student');
  }

  // Keep academic_offering_id / academic_offering_period_id aligned when spine fields change
  if ('program_id' in allowed || 'term_id' in allowed || 'school_id' in allowed || 'enrollment_type' in body) {
    try {
      await (admin as any).rpc('ensure_class_academic_pathway', {
        p_class_id: id,
        p_enrollment_type: typeof body.enrollment_type === 'string' ? body.enrollment_type : null,
      });
      await carryClassOffering(admin, id);
    } catch {
      // Non-fatal: class settings already saved
    }
  }

  return NextResponse.json({ success: true });
}

// ─────────────────────────────────────────────────────────────────────────────
// DELETE /api/classes/[id]
// Caller must be admin or a teacher/school assigned to the class's school.
// ─────────────────────────────────────────────────────────────────────────────
export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const caller = await getCaller();
  if (!caller) return NextResponse.json({ error: 'Staff access required' }, { status: 403 });

  // school role cannot delete classes
  if (caller.role === 'school') {
    return NextResponse.json({ error: 'School accounts cannot delete class records' }, { status: 403 });
  }

  const { id } = await context.params;
  const admin = adminClient();

  const { data: cls } = await admin
    .from('classes')
    .select('school_id, name, teacher_id')
    .eq('id', id)
    .maybeSingle();

  if (!cls) return NextResponse.json({ error: 'Class not found' }, { status: 404 });

  const canManage = await callerCanManageClass(caller, cls.school_id ?? null, cls.teacher_id ?? null);
  if (!canManage) {
    return NextResponse.json(
      { error: 'Access denied: you are not assigned to the school this class belongs to' },
      { status: 403 },
    );
  }

  const removed = await deleteRebuildableClass({
    admin: admin as any,
    classId: id,
    actorId: caller.id,
  });
  if (!removed.ok) {
    return NextResponse.json(
      { error: removed.error, code: removed.code },
      { status: removed.status },
    );
  }

  // Its saved lists and waiting names hold parent phone numbers, so they go with the class.
  await (admin as any).from('finance_workspace_records').delete()
    .in('kind', ['class_list_layout', 'class_list_document', 'class_intake_entry']).like('record_key', `class:${id}:%`);

  await logAudit(admin as any, {
    action: 'delete_class',
    actorId: caller.id,
    resourceType: 'class',
    resourceId: id,
    oldValue: (cls as any)?.name ?? null,
    newValues: { detached_students: removed.detachedStudents, atomic: removed.atomic },
  });
  return NextResponse.json({ success: true, detached_students: removed.detachedStudents });
}
