import { allRows } from '@/lib/supabase/fetch-all-rows';
import { NextRequest, NextResponse } from 'next/server';
import { createClient as createSupabase } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { cleanStudentName } from '@/lib/students/clean-name';
import { cleanGrade, canonicalGrade } from '@/lib/classes/naming';
import { findOrCreateStudentPortal } from '@/lib/students/provision';
import { reinstateStudentToClass } from '@/lib/students/reinstate-to-class';
import { ensureStudentCardIssued } from '@/lib/cards/auto-issue';
import { accessCardCodeForStudent, formatAccessCardCodeDisplay } from '@/lib/access-card-code';
import { currentAcademicPeriod } from '@/lib/reports/coverage';
import { defaultRosterBillingPayload } from '@/lib/rosters/billing-sync';
import { inferCanonicalEnrollmentTypeForClass } from '@/lib/academic/enrollment-type';
import { syncStudentAuthReadiness } from '@/lib/students/student-access-sync';
import { normalizeRillcodTempPassword } from '@/lib/utils/password';
import { isParentCaptured } from '@/lib/parent-claim/captured';
import { joinFamilyByNumber } from '@/lib/parents/sibling-links';
import { phonesMatch } from '@/lib/crm/contact-book';

export const dynamic = 'force-dynamic';

function adminClient() {
  return createSupabase(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

function normalizePhoneInput(raw?: string | null): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7) return '';
  if (digits.length === 11 && digits.startsWith('0')) {
    return `+234${digits.slice(1)}`;
  }
  if (digits.length === 10 && /^[789]/.test(digits)) {
    return `+234${digits}`;
  }
  if (digits.startsWith('234') && digits.length >= 13) {
    return `+${digits}`;
  }
  return trimmed.startsWith('+') ? `+${digits}` : digits;
}

function buildLoginEmailFromName(fullName: string): string {
  const first = fullName
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .trim()
    .split(/\s+/)[0] || 'student';
  const slug = first.slice(0, 14);
  const rand = Math.floor(100 + Math.random() * 900);
  return `${slug}${rand}@rillcod.com`;
}

/**
 * Progressive session-by-session class/grade ledger stored in portal_users.metadata.session_history.
 * Upserts the entry for the current academic session while preserving prior sessions intact
 * (e.g. 2025/2026: JSS 1 → 2026/2027: JSS 2).
 */
function upsertSessionHistory(
  meta: Record<string, any>,
  entry: { session: string; class_id: string; class_name: string; grade: string | null; recorded_at: string },
) {
  const prev = Array.isArray(meta.session_history) ? meta.session_history : [];
  const filtered = prev.filter(
    (item: any) => item && typeof item === 'object' && String(item.session || '') !== entry.session,
  );
  return [...filtered, entry];
}

async function syncClassActiveCount(admin: ReturnType<typeof adminClient>, classId: string) {
  const { data: activeTotal } = await (admin as any).rpc('active_class_student_count', { p_class_id: classId });
  if (typeof activeTotal === 'number') {
    await admin.from('classes').update({ current_students: activeTotal }).eq('id', classId);
  }
}

async function authorizeStaffForClass(classId: string) {
  const admin = adminClient();
  const serverSupabase = await createServerClient();
  const { data: { user }, error: authErr } = await serverSupabase.auth.getUser();
  if (authErr || !user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };

  const { data: caller } = await admin
    .from('portal_users')
    .select('role, id, school_id, full_name')
    .eq('id', user.id)
    .single();

  if (!caller || !['admin', 'teacher', 'school'].includes(caller.role)) {
    return { error: NextResponse.json({ error: 'Access denied' }, { status: 403 }) };
  }

  const { data: cls, error: clsErr } = await admin
    .from('classes')
    .select('id, name, school_id, program_id, term_id, qa_grade_key, qa_grade_band, academic_offerings(enrollment_type)')
    .eq('id', classId)
    .single();

  if (clsErr || !cls) {
    return { error: NextResponse.json({ error: 'Class not found' }, { status: 404 }) };
  }

  if (caller.role === 'school' && cls.school_id && caller.school_id !== cls.school_id) {
    return { error: NextResponse.json({ error: 'Class is outside your school scope' }, { status: 403 }) };
  }
  if (caller.role === 'teacher' && cls.school_id) {
    const { data: ts } = await admin
      .from('teacher_schools')
      .select('school_id')
      .eq('teacher_id', caller.id)
      .eq('school_id', cls.school_id)
      .maybeSingle();
    if (caller.school_id !== cls.school_id && !ts) {
      return { error: NextResponse.json({ error: 'You are not assigned to this class school' }, { status: 403 }) };
    }
  }

  let schoolName: string | null = null;
  if (cls.school_id) {
    const { data: school } = await admin
      .from('schools')
      .select('name')
      .eq('id', cls.school_id)
      .maybeSingle();
    schoolName = school?.name ?? null;
  }

  const classEnrollmentType = inferCanonicalEnrollmentTypeForClass({
    academicOfferings: (cls as any).academic_offerings,
    className: cls.name,
    schoolId: cls.school_id,
    schoolName,
  });

  return { admin, caller, cls, schoolName, classEnrollmentType };
}

/**
 * GET /api/classes/[id]/intake
 * Lightweight school student directory for instant 0ms client-side autocomplete,
 * smart duplicate detection, and auto-fill (including parent verification status).
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: classId } = await context.params;
    const auth = await authorizeStaffForClass(classId);
    if ('error' in auth) return auth.error;
    const { admin, cls } = auth;

    let q = admin
      .from('portal_users')
      .select('id, full_name, grade, class_id, section_class, is_active, metadata')
      .eq('role', 'student')
      .neq('is_deleted', true)
      .order('full_name')
      .limit(1200);

    if (cls.school_id) {
      q = q.eq('school_id', cls.school_id);
    } else {
      q = q.eq('class_id', classId);
    }

    const { data: portalRows, error: qErr } = await allRows(q);
    if (qErr) return NextResponse.json({ error: qErr.message }, { status: 500 });

    const { data: classRosterRows } = await allRows((admin as any)
      .from('class_term_rosters')
      .select('student_id, status, updated_at, reinstated_at, started_at')
      .eq('class_id', classId));
    const withdrawnInThisClass = new Set<string>();
    const latestRosterByStudent = new Map<string, any>();
    for (const rr of (classRosterRows ?? []) as any[]) {
      if (!rr?.student_id) continue;
      const prev = latestRosterByStudent.get(rr.student_id);
      const rMs = Date.parse(rr.reinstated_at || rr.updated_at || rr.started_at || '') || 0;
      const pMs = Date.parse(prev?.reinstated_at || prev?.updated_at || prev?.started_at || '') || 0;
      if (!prev || rMs >= pMs) latestRosterByStudent.set(rr.student_id, rr);
    }
    for (const [sid, rr] of latestRosterByStudent.entries()) {
      if (['withdrawn', 'ended', 'removed', 'completed'].includes(String(rr.status ?? '').toLowerCase())) {
        withdrawnInThisClass.add(sid);
      }
    }

    const rows = portalRows ?? [];
    const userIds = rows.map((r: any) => r.id).filter(Boolean);

    const studentByUserId = new Map<string, any>();
    const verifiedStudentTableIds = new Set<string>();
    const consentByStudentId = new Map<string, { parent_name?: string | null; parent_phone?: string | null; signed_at?: string | null }>();
    const unlinkedConsentEntries: Array<{
      id: string;
      full_name: string;
      grade?: string | null;
      parent_name?: string | null;
      parent_phone?: string | null;
    }> = [];

    if (userIds.length > 0) {
      const { data: stRows } = await admin
        .from('students')
        .select('id, user_id, parent_phone, parent_name')
        .in('user_id', userIds);

      const stIds: string[] = [];
      for (const st of stRows ?? []) {
        if ((st as any).user_id) {
          studentByUserId.set((st as any).user_id, st);
          if ((st as any).id) stIds.push((st as any).id);
        }
      }
      if (stIds.length > 0) {
        const { data: links } = await admin
          .from('parent_student_links')
          .select('student_id')
          .in('student_id', stIds);
        for (const l of links ?? []) {
          if ((l as any).student_id) verifiedStudentTableIds.add((l as any).student_id);
        }
      }
    }

    // Merge Parent Consent Form responses for this school so children whose parents already
    // submitted consent forms immediately see their record & acknowledge with zero duplicates!
    if (cls.school_id) {
      const { data: forms } = await admin
        .from('consent_forms')
        .select('id')
        .eq('school_id', cls.school_id)
        .limit(100);
      const formIds = (forms ?? []).map((f: any) => f.id).filter(Boolean);
      if (formIds.length > 0) {
        const [{ data: responses }, { data: leads }] = await Promise.all([
          admin
            .from('consent_responses')
            .select('id, student_id, parent_id, response_data, signed_at')
            .in('form_id', formIds)
            .order('signed_at', { ascending: false })
            .limit(600),
          admin
            .from('form_leads')
            .select('id, matched_student_id, response_data, submitted_at')
            .in('form_id', formIds)
            .order('submitted_at', { ascending: false })
            .limit(600),
        ]);

        const knownPortalNames = new Set(
          rows.map((r: any) => String(r.full_name || '').trim().toLowerCase()).filter(Boolean),
        );

        for (const resp of responses ?? []) {
          const rd = (resp.response_data && typeof resp.response_data === 'object'
            ? resp.response_data
            : {}) as Record<string, any>;
          const pName = String(rd.parent_name || rd.guardian_name || rd.parentName || '').trim() || null;
          const pPhone = normalizePhoneInput(rd.parent_phone || rd.phone || rd.whatsapp || rd.parentPhone) || null;
          const cName = cleanStudentName(String(rd.student_name || rd.child_name || rd.studentName || rd.full_name || ''));
          const cGrade = cleanGrade(String(rd.grade || rd.student_grade || rd.class_level || '')) || null;

          if (resp.student_id && !consentByStudentId.has(resp.student_id)) {
            consentByStudentId.set(resp.student_id, {
              parent_name: pName,
              parent_phone: pPhone,
              signed_at: resp.signed_at,
            });
          } else if (cName.length >= 2 && !knownPortalNames.has(cName.toLowerCase())) {
            knownPortalNames.add(cName.toLowerCase());
            unlinkedConsentEntries.push({
              id: `consent:${resp.id}`,
              full_name: cName,
              grade: cGrade,
              parent_name: pName,
              parent_phone: pPhone,
            });
          }
        }

        // Also merge public consent form leads (including multi-sibling children[])
        for (const lead of leads ?? []) {
          const rd = (lead.response_data && typeof lead.response_data === 'object'
            ? lead.response_data
            : {}) as Record<string, any>;
          const pName = String(rd.parent_name || rd.guardian_name || '').trim() || null;
          const pPhone = normalizePhoneInput(rd.parent_whatsapp || rd.parent_phone || rd.phone) || null;
          if (lead.matched_student_id && !consentByStudentId.has(lead.matched_student_id)) {
            consentByStudentId.set(lead.matched_student_id, {
              parent_name: pName,
              parent_phone: pPhone,
              signed_at: lead.submitted_at,
            });
          }
          const childrenList = Array.isArray(rd.children) && rd.children.length > 0
            ? (rd.children as Array<Record<string, any>>)
            : [{ name: rd.child_name, class: rd.child_class }];
          for (let ci = 0; ci < childrenList.length; ci++) {
            const entry = childrenList[ci];
            const cName = cleanStudentName(String(entry?.name || ''));
            const cGrade = cleanGrade(String(entry?.class || rd.child_class || '')) || null;
            if (cName.length >= 2 && !knownPortalNames.has(cName.toLowerCase())) {
              knownPortalNames.add(cName.toLowerCase());
              unlinkedConsentEntries.push({
                id: `consent:lead:${lead.id}:${ci}`,
                full_name: cName,
                grade: cGrade,
                parent_name: pName,
                parent_phone: pPhone,
              });
            }
          }
        }
      }
    }

    const candidates = [
      ...rows.map((r: any) => {
        const meta = (r.metadata && typeof r.metadata === 'object' ? r.metadata : {}) as Record<string, any>;
        const st = studentByUserId.get(r.id);
        const consent = consentByStudentId.get(r.id) || (st?.id ? consentByStudentId.get(st.id) : undefined);
        const parentPhone = String(st?.parent_phone || consent?.parent_phone || meta.parent_phone || '').trim() || null;
        const parentName = String(st?.parent_name || consent?.parent_name || meta.parent_name || '').trim() || null;
        const parentVerified = Boolean(st?.id && verifiedStudentTableIds.has(st.id));
        const consentSigned = Boolean(consent);
        return {
          id: r.id,
          full_name: r.full_name,
          grade: r.grade || null,
          class_id: r.class_id || null,
          section_class: r.section_class || null,
          is_active: r.is_active !== false,
          in_this_class: r.class_id === classId && r.is_active !== false && !withdrawnInThisClass.has(r.id),
          parent_name: parentName,
          parent_phone: parentPhone,
          parent_verified: parentVerified,
          consent_signed: consentSigned,
        };
      }),
      ...unlinkedConsentEntries.map((u) => ({
        id: u.id,
        full_name: u.full_name,
        grade: u.grade || null,
        class_id: null,
        section_class: 'Consent Form',
        is_active: true,
        in_this_class: false,
        parent_name: u.parent_name || null,
        parent_phone: u.parent_phone || null,
        parent_verified: false,
        consent_signed: true,
      })),
    ];

    return NextResponse.json({ candidates }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Unexpected error' }, { status: 500 });
  }
}

/**
 * POST /api/classes/[id]/intake
 * Unified endpoint for both Teachers and Admins:
 *  1. action: 'intake_add' — Digital first-day / pass-around class intake (optional parent phone).
 *  2. action: 'cohort_hygiene' — Cleanly separate old vs new session students:
 *     'confirm_current' | 'archive_old' | 'promote_to_class'
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: classId } = await context.params;
    const auth = await authorizeStaffForClass(classId);
    if ('error' in auth) return auth.error;
    const { admin, caller, cls, schoolName, classEnrollmentType } = auth;

    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || '').trim();
    const period = currentAcademicPeriod();
    const currentSession = period.periodLabel;
    const nowIso = new Date().toISOString();

    // ── 1. Digital Class Intake Add ─────────────────────────────────────────
    if (action === 'intake_add') {
      const cleanedName = cleanStudentName(String(body?.full_name || ''));
      if (!cleanedName || cleanedName.length < 2) {
        return NextResponse.json({ error: 'Please enter the student full name.' }, { status: 400 });
      }
      const rawGrade = String(body?.grade || cls.qa_grade_key || '').trim();
      const resolvedGrade = cleanGrade(rawGrade) || canonicalGrade(cls.qa_grade_key || cls.name) || rawGrade || null;
      let parentPhone = normalizePhoneInput(body?.parent_phone);
      let parentName = String(body?.parent_name || '').trim() || null;
      // The phone is in a learner's hands: never hand out someone else's password.
      const fromKiosk = body?.kiosk === true;
      const rawMatchId = String(body?.matched_student_id || '').trim() || null;
      const explicitMatchId = rawMatchId && !rawMatchId.startsWith('consent:') ? rawMatchId : null;

      // Resolve existing student cleanly:
      // 1) Explicit matched_student_id picked in Pass-Around Kiosk / autocomplete
      // 2) Exact name already in this class
      // 3) Exact name anywhere in this school (even if still attached to last term's class_id)
      let existingMatched: any = null;
      if (explicitMatchId) {
        const { data } = await admin
          .from('portal_users')
          .select('id, full_name, email, grade, class_id, metadata')
          .eq('id', explicitMatchId)
          .eq('role', 'student')
          .neq('is_deleted', true)
          .maybeSingle();
        existingMatched = data;
      }

      const { data: existingInClass } = existingMatched?.class_id === classId
        ? { data: existingMatched }
        : await admin
            .from('portal_users')
            .select('id, full_name, email, grade, metadata')
            .eq('class_id', classId)
            .eq('role', 'student')
            .neq('is_deleted', true)
            .ilike('full_name', cleanedName)
            .maybeSingle();

      let studentId: string;
      let studentEmail: string;
      let tempPassword: string | null = null;
      let created = false;
      let existingMeta: Record<string, any> = {};

      if (existingInClass) {
        studentId = existingInClass.id;
        studentEmail = existingInClass.email;
        existingMeta = (existingInClass.metadata && typeof existingInClass.metadata === 'object'
          ? existingInClass.metadata
          : {}) as Record<string, any>;
        // Reactivate soft-withdrawn students in this class on Pass-Around Kiosk / Quick Add
        await reinstateStudentToClass(admin, {
          studentId,
          classId,
          actor: { id: caller.id, role: caller.role },
          grade: resolvedGrade || existingInClass.grade || undefined,
          forceCrossTeacher: true,
        });
      } else {
        // Also check if an existing student with the same name exists anywhere in this school
        // (including prior-session classes like JSS 1 → JSS 2, or unassigned/archived rows)
        let existingInSchool: any = existingMatched;
        if (!existingInSchool && cls.school_id) {
          const { data } = await admin
            .from('portal_users')
            .select('id, full_name, email, grade, class_id, metadata')
            .eq('school_id', cls.school_id)
            .eq('role', 'student')
            .neq('is_deleted', true)
            .ilike('full_name', cleanedName)
            .limit(2);
          if ((data ?? []).length > 1) {
            return NextResponse.json({ error: `More than one learner is called ${cleanedName}. The teacher will choose the right one.`, code: 'NAME_CHOICE' }, { status: 409 });
          }
          existingInSchool = data?.[0] ?? null;
        }

        if (existingInSchool) {
          studentId = existingInSchool.id;
          studentEmail = existingInSchool.email;
          existingMeta = (existingInSchool.metadata && typeof existingInSchool.metadata === 'object'
            ? existingInSchool.metadata
            : {}) as Record<string, any>;
        } else {
          const email = buildLoginEmailFromName(cleanedName);
          const provisioned = await findOrCreateStudentPortal(admin, {
            email,
            fullName: cleanedName,
            schoolId: cls.school_id,
            schoolName,
            classId,
            sectionClass: cls.name,
            grade: resolvedGrade,
            enrollmentType: classEnrollmentType,
            passwordPolicy: 'set',
            archiveCredentials: true,
            batchLabel: `class-intake-${currentSession}`,
            classNameForArchive: cls.name,
          });
          if (!provisioned.ok || !provisioned.studentId) {
            return NextResponse.json(
              { error: provisioned.error || 'Could not create student record.' },
              { status: provisioned.status || 500 },
            );
          }
          studentId = provisioned.studentId;
          studentEmail = provisioned.email || email;
          tempPassword = provisioned.password ?? null;
          created = Boolean(provisioned.created);
        }

        // Enroll into class & activate class_term_rosters
        const reinstated = await reinstateStudentToClass(admin, {
          studentId,
          classId,
          actor: { id: caller.id, role: caller.role },
          grade: resolvedGrade,
          forceCrossTeacher: true,
        });
        if (!reinstated.ok) {
          return NextResponse.json({ error: reinstated.error }, { status: 400 });
        }
      }

      // Ensure returning/matched students in Pass-Around Kiosk also get their archived password
      // (and have Auth readiness synced) so EVERY student sees their full login card!
      if (!tempPassword && studentEmail) {
        await syncStudentAuthReadiness(admin, [
          {
            id: studentId,
            full_name: cleanedName,
            email: studentEmail,
            school_id: cls.school_id,
            school_name: schoolName,
            section_class: cls.name,
          },
        ]).catch(() => { });

        const { data: archivedCred } = fromKiosk ? { data: null } : await admin
          .from('registration_results')
          .select('password')
          .eq('email', studentEmail.trim().toLowerCase())
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (archivedCred?.password) {
          tempPassword = normalizeRillcodTempPassword(archivedCred.password);
        }
      }

      // What a learner types never replaces details their parent has confirmed.
      if ((parentPhone || parentName) && await isParentCaptured(admin, studentId)) {
        parentPhone = '';
        parentName = null;
      }

      // Stamp confirmed_session + progressive session_history + optional parent_phone
      const nextMeta: Record<string, any> = {
        ...existingMeta,
        confirmed_session: currentSession,
        intake_recorded_by: caller.id,
        intake_recorded_at: nowIso,
        session_history: upsertSessionHistory(existingMeta, {
          session: currentSession,
          class_id: classId,
          class_name: cls.name,
          grade: resolvedGrade,
          recorded_at: nowIso,
        }),
      };
      if (parentPhone) {
        nextMeta.parent_phone = parentPhone;
        nextMeta.parent_phone_source = 'class_intake';
      }
      if (parentName && !nextMeta.parent_name) {
        nextMeta.parent_name = parentName;
      }

      const portalUpdate: Record<string, any> = {
        full_name: cleanedName,
        enrollment_type: classEnrollmentType,
        is_active: true,
        metadata: nextMeta,
        updated_at: nowIso,
      };
      if (resolvedGrade) portalUpdate.grade = resolvedGrade;
      await admin.from('portal_users').update(portalUpdate).eq('id', studentId);

      // Sync students table row (create if missing so parent_phone & ParentClaim work seamlessly)
      const { data: existingStudentRow } = await admin
        .from('students')
        .select('id, parent_phone')
        .eq('user_id', studentId)
        .maybeSingle();

      if (existingStudentRow) {
        const studentPatch: Record<string, any> = {
          full_name: cleanedName,
          name: cleanedName,
          current_class: cls.name,
          is_active: true,
        };
        if (resolvedGrade) {
          studentPatch.grade = resolvedGrade;
          studentPatch.grade_level = resolvedGrade;
        }
        if (parentPhone) {
          studentPatch.parent_phone = parentPhone;
        }
        if (parentName) {
          studentPatch.parent_name = parentName;
        }
        await admin.from('students').update(studentPatch).eq('id', existingStudentRow.id);
        // The number may belong to a parent we already have: one family, one home.
        if (parentPhone && cls.school_id) {
          await joinFamilyByNumber(admin, {
            studentRowId: existingStudentRow.id, studentName: cleanedName, schoolId: cls.school_id,
            phone: parentPhone, numberIsTheirs: false, source: 'class-intake.known-number', actorId: caller.id,
          }).catch((err) => console.warn('[class-intake] family join failed:', err));
        }
      } else {
        const { error: recordError } = await admin.from('students').insert({
          user_id: studentId,
          name: cleanedName,
          full_name: cleanedName,
          email: studentEmail,
          school_id: cls.school_id,
          school_name: schoolName,
          current_class: cls.name,
          grade: resolvedGrade,
          grade_level: resolvedGrade,
          parent_name: parentName,
          parent_phone: parentPhone || null,
          is_active: true,
          status: 'approved',
          created_by: caller.id,
        } as any);
        if (recordError) console.error('[class-intake] student record not saved:', recordError.message);
      }

      await syncClassActiveCount(admin, classId);

      // Auto-issue RC card non-blockingly so student is immediately result-ready
      void ensureStudentCardIssued(admin as any, {
        holderId: studentId,
        schoolId: cls.school_id,
        classId,
        actorId: caller.id,
      }).catch(() => { });

      return NextResponse.json({
        ok: true,
        created,
        student: {
          id: studentId,
          full_name: cleanedName,
          grade: resolvedGrade,
          email: studentEmail,
          password: tempPassword,
          rc_code: formatAccessCardCodeDisplay(accessCardCodeForStudent(studentId)),
          parent_phone: parentPhone || null,
          session_status: 'confirmed_current',
        },
      });
    }

    // ── 1b. Batch Teacher-Verified Intake Commit (Zero-Lag Queue → Single Commit) ─
    if (action === 'intake_batch_commit') {
      const entries: Array<{
        full_name?: string;
        grade?: string;
        parent_name?: string;
        parent_phone?: string;
        matched_student_id?: string | null;
        local_id?: string;
        is_new?: boolean;
      }> = Array.isArray(body?.entries) ? body.entries : [];

      if (entries.length === 0) {
        return NextResponse.json({ error: 'No intake entries to verify and save.' }, { status: 400 });
      }

      const savedIds: string[] = [];
      let linkedExisting = 0;
      let createdNew = 0;
      const errors: string[] = [];
      const createdCredentials: Array<{
        student_id: string;
        full_name: string;
        grade: string | null;
        email: string;
        password: string | null;
        rc_code: string;
      }> = [];

      for (const entry of entries) {
        const cleanedName = cleanStudentName(String(entry?.full_name || ''));
        if (!cleanedName || cleanedName.length < 2) {
          errors.push(`Skipped blank or invalid name.`);
          continue;
        }
        const rawGrade = String(entry?.grade || cls.qa_grade_key || '').trim();
        const resolvedGrade = cleanGrade(rawGrade) || canonicalGrade(cls.qa_grade_key || cls.name) || rawGrade || null;
        let parentPhone = normalizePhoneInput(entry?.parent_phone);
        let parentName = String(entry?.parent_name || '').trim() || null;
        const rawMatchId = String(entry?.matched_student_id || '').trim() || null;
        const explicitMatchId = rawMatchId && !rawMatchId.startsWith('consent:') ? rawMatchId : null;

        let studentId: string | null = null;
        let studentEmail = '';
        let existingMeta: Record<string, any> = {};
        let isExisting = false;

        if (explicitMatchId) {
          const { data: matched } = await admin
            .from('portal_users')
            .select('id, full_name, email, class_id, is_active, metadata')
            .eq('id', explicitMatchId)
            .eq('role', 'student')
            .maybeSingle();
          if (matched) {
            studentId = matched.id;
            studentEmail = matched.email;
            existingMeta = (matched.metadata && typeof matched.metadata === 'object'
              ? matched.metadata
              : {}) as Record<string, any>;
            isExisting = true;
          }
        }

        if (!studentId) {
          // Exact name match in this class first
          const { data: sameName, error: sameNameError } = await admin
            .from('portal_users')
            .select('id, full_name, email, metadata, class_id')
            .eq('role', 'student')
            .neq('is_deleted', true)
            .eq(cls.school_id ? 'school_id' : 'class_id', cls.school_id ?? classId)
            .ilike('full_name', cleanedName)
            .limit(10);
          if (sameNameError) {
            errors.push(`${cleanedName}: could not be checked. Please try again.`);
            continue;
          }
          const here = entry?.is_new === true ? [] : (sameName ?? []).filter((s: any) => s.class_id === classId);
          if (entry?.is_new !== true && (here.length > 1 || (!here.length && sameName?.length))) {
            errors.push(`${cleanedName}: a learner with this name is already in the school. Link them, or choose "Different learner".`);
            continue;
          }
          const inClass = here[0];
          if (inClass) {
            studentId = inClass.id;
            studentEmail = inClass.email;
            existingMeta = (inClass.metadata && typeof inClass.metadata === 'object'
              ? inClass.metadata
              : {}) as Record<string, any>;
            isExisting = true;
          }
        }

        if (!studentId) {
          const email = buildLoginEmailFromName(cleanedName);
          const provisioned = await findOrCreateStudentPortal(admin, {
            email,
            fullName: cleanedName,
            schoolId: cls.school_id,
            schoolName,
            classId,
            sectionClass: cls.name,
            grade: resolvedGrade,
            enrollmentType: classEnrollmentType,
            passwordPolicy: 'set',
            archiveCredentials: true,
            batchLabel: `class-intake-${currentSession}`,
            classNameForArchive: cls.name,
          });
          if (!provisioned.ok || !provisioned.studentId) {
            errors.push(`${cleanedName}: ${provisioned.error || 'Could not create student'}`);
            continue;
          }
          studentId = provisioned.studentId;
          studentEmail = provisioned.email || email;
          createdNew += 1;
          createdCredentials.push({
            student_id: studentId,
            full_name: cleanedName,
            grade: resolvedGrade,
            email: studentEmail,
            password: provisioned.password ?? null,
            rc_code: formatAccessCardCodeDisplay(accessCardCodeForStudent(studentId)),
          });
        } else {
          linkedExisting += 1;
        }

        // Enroll / activate in this class
        const reinstated = await reinstateStudentToClass(admin, {
          studentId,
          classId,
          actor: { id: caller.id, role: caller.role },
          grade: resolvedGrade,
          forceCrossTeacher: true,
        });
        if (!reinstated.ok) {
          errors.push(`${cleanedName}: ${reinstated.error}`);
          continue;
        }

        // What a learner types never replaces details their parent has confirmed.
        if ((parentPhone || parentName) && await isParentCaptured(admin, studentId)) {
          parentPhone = '';
          parentName = null;
        }

        const nextMeta: Record<string, any> = {
          ...existingMeta,
          confirmed_session: currentSession,
          intake_verified_by: caller.id,
          intake_verified_at: nowIso,
          session_history: upsertSessionHistory(existingMeta, {
            session: currentSession,
            class_id: classId,
            class_name: cls.name,
            grade: resolvedGrade,
            recorded_at: nowIso,
          }),
        };
        if (parentPhone) {
          nextMeta.parent_phone = parentPhone;
          if (!nextMeta.parent_phone_source) nextMeta.parent_phone_source = 'class_intake';
        }
        if (parentName && !nextMeta.parent_name) {
          nextMeta.parent_name = parentName;
        }

        const portalUpdate: Record<string, any> = {
          full_name: cleanedName,
          enrollment_type: classEnrollmentType,
          is_active: true,
          metadata: nextMeta,
          updated_at: nowIso,
        };
        if (resolvedGrade) portalUpdate.grade = resolvedGrade;
        await admin.from('portal_users').update(portalUpdate).eq('id', studentId);

        const { data: existingStudentRow } = await admin
          .from('students')
          .select('id, parent_phone')
          .eq('user_id', studentId)
          .maybeSingle();

        if (existingStudentRow) {
          const studentPatch: Record<string, any> = {
            full_name: cleanedName,
            name: cleanedName,
            current_class: cls.name,
            is_active: true,
          };
          if (resolvedGrade) {
            studentPatch.grade = resolvedGrade;
            studentPatch.grade_level = resolvedGrade;
          }
          if (parentPhone) {
            studentPatch.parent_phone = parentPhone;
          }
          if (parentName) {
            studentPatch.parent_name = parentName;
          }
          await admin.from('students').update(studentPatch).eq('id', existingStudentRow.id);
          // The number may belong to a parent we already have: one family, one home.
          if (parentPhone && cls.school_id) {
            await joinFamilyByNumber(admin, {
              studentRowId: existingStudentRow.id, studentName: cleanedName, schoolId: cls.school_id,
              phone: parentPhone, numberIsTheirs: false, source: 'class-intake.known-number', actorId: caller.id,
            }).catch((err) => console.warn('[class-intake] family join failed:', err));
          }
        } else {
          const { error: recordError } = await admin.from('students').insert({
            user_id: studentId,
            name: cleanedName,
            full_name: cleanedName,
            email: studentEmail,
            school_id: cls.school_id,
            school_name: schoolName,
            current_class: cls.name,
            grade: resolvedGrade,
            grade_level: resolvedGrade,
            parent_name: parentName,
            parent_phone: parentPhone || null,
            is_active: true,
            status: 'approved',
            created_by: caller.id,
          } as any);
        if (recordError) console.error('[class-intake] student record not saved:', recordError.message);
        }

        if (entry?.local_id) savedIds.push(String(entry.local_id));
        if (!isExisting) {
          void ensureStudentCardIssued(admin as any, {
            holderId: studentId,
            schoolId: cls.school_id,
            classId,
            actorId: caller.id,
          }).catch(() => { });
        }
      }

      await syncClassActiveCount(admin, classId);

      const committed = linkedExisting + createdNew;
      return NextResponse.json({
        ok: committed > 0,
        committed,
        linked_existing: linkedExisting,
        created_new: createdNew,
        created_credentials: createdCredentials,
        errors,
        saved_ids: savedIds,
        message: `Saved ${committed} student${committed === 1 ? '' : 's'} (${linkedExisting} matched existing, ${createdNew} new).`,
      });
    }

    // ── 2. Session Cohort Hygiene (Fix Old & New Mumbled Records) ───────────
    if (action === 'cohort_hygiene') {
      const operation = String(body?.operation || '').trim();
      const studentIds: string[] = Array.isArray(body?.student_ids)
        ? body.student_ids.map((v: any) => String(v)).filter(Boolean)
        : [];
      if (studentIds.length === 0) {
        return NextResponse.json({ error: 'Select at least one student.' }, { status: 400 });
      }

      const { data: targetStudents } = await admin
        .from('portal_users')
        .select('id, full_name, grade, metadata, class_id')
        .in('id', studentIds)
        .eq('role', 'student');

      const validStudents = targetStudents ?? [];
      if (validStudents.length === 0) {
        return NextResponse.json({ error: 'No matching students found.' }, { status: 404 });
      }

      if (operation === 'confirm_current') {
        const billingPayload = await defaultRosterBillingPayload(admin as any, cls);
        for (const st of validStudents) {
          const meta = (st.metadata && typeof st.metadata === 'object' ? st.metadata : {}) as Record<string, any>;
          await admin
            .from('portal_users')
            .update({
              metadata: {
                ...meta,
                confirmed_session: currentSession,
                confirmed_by: caller.id,
                confirmed_at: nowIso,
              },
              updated_at: nowIso,
            })
            .eq('id', st.id);

          let lookup = (admin as any)
            .from('class_term_rosters')
            .select('id')
            .eq('class_id', classId)
            .eq('student_id', st.id)
            .limit(1);
          lookup = cls.term_id ? lookup.eq('term_id', cls.term_id) : lookup.is('term_id', null);
          const { data: existingRoster } = await lookup.maybeSingle();
          if (existingRoster?.id) {
            await (admin as any)
              .from('class_term_rosters')
              .update({ status: 'active', ended_at: null, reinstated_at: nowIso, updated_at: nowIso })
              .eq('id', existingRoster.id);
          } else {
            await (admin as any)
              .from('class_term_rosters')
              .insert({
                class_id: classId,
                student_id: st.id,
                term_id: cls.term_id ?? null,
                school_id: cls.school_id ?? null,
                program_id: cls.program_id ?? null,
                status: 'active',
                started_at: nowIso,
                created_by: caller.id,
                ...billingPayload,
              });
          }
        }
        await syncClassActiveCount(admin, classId);
        return NextResponse.json({
          ok: true,
          operation,
          affected: validStudents.length,
          message: `Confirmed ${validStudents.length} student${validStudents.length === 1 ? '' : 's'} for ${currentSession}.`,
        });
      }

      if (operation === 'archive_old') {
        for (const st of validStudents) {
          const meta = (st.metadata && typeof st.metadata === 'object' ? st.metadata : {}) as Record<string, any>;
          await admin
            .from('portal_users')
            .update({
              class_id: null,
              is_active: false,
              metadata: {
                ...meta,
                enrollment_status: 'withdrawn',
                archived_from_class_id: classId,
                archived_from_class_name: cls.name,
                archived_at: nowIso,
                archived_by: caller.id,
                archived_session: currentSession,
              },
              updated_at: nowIso,
            })
            .eq('id', st.id);

          await admin
            .from('students')
            .update({ is_active: false })
            .eq('user_id', st.id);

          if (cls.program_id) {
            await admin
              .from('enrollments')
              .update({
                status: 'suspended',
                updated_at: nowIso,
                notes: 'Archived from prior-session class roster; history and reports preserved.',
              })
              .eq('user_id', st.id)
              .eq('program_id', cls.program_id);
          }

          let lookup = (admin as any)
            .from('class_term_rosters')
            .select('id')
            .eq('class_id', classId)
            .eq('student_id', st.id)
            .limit(1);
          lookup = cls.term_id ? lookup.eq('term_id', cls.term_id) : lookup.is('term_id', null);
          const { data: existingRoster } = await lookup.maybeSingle();
          if (existingRoster?.id) {
            await (admin as any)
              .from('class_term_rosters')
              .update({ status: 'withdrawn', ended_at: nowIso, updated_at: nowIso })
              .eq('id', existingRoster.id);
          } else {
            await (admin as any)
              .from('class_term_rosters')
              .insert({
                class_id: classId,
                student_id: st.id,
                term_id: cls.term_id ?? null,
                school_id: cls.school_id ?? null,
                program_id: cls.program_id ?? null,
                status: 'withdrawn',
                ended_at: nowIso,
                created_by: caller.id,
              });
          }
        }
        await syncClassActiveCount(admin, classId);
        return NextResponse.json({
          ok: true,
          operation,
          affected: validStudents.length,
          message: `Archived ${validStudents.length} withdrawn/prior-session student${validStudents.length === 1 ? '' : 's'} from ${cls.name}. Active counts & reports now reflect only remaining students; archived records can be reinstated anytime.`,
        });
      }

      if (operation === 'reinstate_withdrawn') {
        let restored = 0;
        for (const st of validStudents) {
          const meta = (st.metadata && typeof st.metadata === 'object' ? st.metadata : {}) as Record<string, any>;
          await admin
            .from('portal_users')
            .update({
              is_active: true,
              metadata: {
                ...meta,
                enrollment_status: 'active',
                confirmed_session: currentSession,
                reinstated_at: nowIso,
                reinstated_by: caller.id,
              },
              updated_at: nowIso,
            })
            .eq('id', st.id);

          await admin
            .from('students')
            .update({ is_active: true, current_class: cls.name })
            .eq('user_id', st.id);

          const res = await reinstateStudentToClass(admin, {
            studentId: st.id,
            classId,
            actor: { id: caller.id, role: caller.role },
            grade: st.grade || canonicalGrade(cls.qa_grade_key || cls.name) || undefined,
            forceCrossTeacher: caller.role === 'admin',
          });
          if (res.ok) restored += 1;
        }
        await syncClassActiveCount(admin, classId);
        return NextResponse.json({
          ok: restored > 0,
          operation,
          affected: restored,
          message: `Reinstated ${restored} returning student${restored === 1 ? '' : 's'} back into ${cls.name} for ${currentSession}.`,
        });
      }

      if (operation === 'sync_grades_to_class') {
        const targetGrade =
          cleanGrade(String(body?.target_grade || ''))
          || canonicalGrade(cls.qa_grade_key || cls.name)
          || null;
        if (!targetGrade) {
          return NextResponse.json({ error: 'Choose a target grade to upgrade these students to.' }, { status: 400 });
        }
        let upgraded = 0;
        for (const st of validStudents) {
          const meta = (st.metadata && typeof st.metadata === 'object' ? st.metadata : {}) as Record<string, any>;
          await admin
            .from('portal_users')
            .update({
              grade: targetGrade,
              section_class: cls.name,
              metadata: {
                ...meta,
                confirmed_session: currentSession,
                grade_upgraded_at: nowIso,
                grade_upgraded_by: caller.id,
                session_history: upsertSessionHistory(meta, {
                  session: currentSession,
                  class_id: classId,
                  class_name: cls.name,
                  grade: targetGrade,
                  recorded_at: nowIso,
                }),
              },
              updated_at: nowIso,
            })
            .eq('id', st.id);

          const { data: updatedSt } = await admin
            .from('students')
            .update({
              grade: targetGrade,
              grade_level: targetGrade,
              current_class: cls.name,
              section: cls.name,
              updated_at: nowIso,
            })
            .eq('user_id', st.id)
            .select('id');

          if (!updatedSt || updatedSt.length === 0) {
            await admin
              .from('students')
              .update({
                user_id: st.id,
                grade: targetGrade,
                grade_level: targetGrade,
                current_class: cls.name,
                section: cls.name,
                updated_at: nowIso,
              })
              .ilike('full_name', st.full_name)
              .eq('school_id', cls.school_id ?? '');
          }
          upgraded += 1;
        }
        return NextResponse.json({
          ok: true,
          operation,
          affected: upgraded,
          message: `Upgraded ${upgraded} student${upgraded === 1 ? '' : 's'} (including consent-form records) to ${targetGrade} in ${cls.name}.`,
        });
      }

      if (operation === 'promote_to_class') {
        const destClassId = String(body?.destination_class_id || '').trim();
        if (!destClassId || destClassId === classId) {
          return NextResponse.json({ error: 'Choose a destination class to move students into.' }, { status: 400 });
        }
        const { data: destCls } = await admin
          .from('classes')
          .select('id, name, school_id, qa_grade_key')
          .eq('id', destClassId)
          .single();
        if (!destCls) {
          return NextResponse.json({ error: 'Destination class not found.' }, { status: 404 });
        }
        if (cls.school_id && destCls.school_id && cls.school_id !== destCls.school_id && caller.role !== 'admin') {
          return NextResponse.json({ error: 'Destination class must belong to the same school.' }, { status: 403 });
        }

        const explicitGrade = cleanGrade(String(body?.target_grade || '')) || canonicalGrade(destCls.qa_grade_key || destCls.name) || null;
        let moved = 0;
        const errors: string[] = [];

        for (const st of validStudents) {
          const res = await reinstateStudentToClass(admin, {
            studentId: st.id,
            classId: destClassId,
            actor: { id: caller.id, role: caller.role },
            grade: explicitGrade || st.grade || undefined,
            forceCrossTeacher: caller.role === 'admin',
          });
          if (!res.ok) {
            errors.push(`${st.full_name}: ${res.error}`);
            continue;
          }
          const meta = (st.metadata && typeof st.metadata === 'object' ? st.metadata : {}) as Record<string, any>;
          await admin
            .from('portal_users')
            .update({
              metadata: {
                ...meta,
                confirmed_session: currentSession,
                promoted_from_class_id: classId,
                promoted_at: nowIso,
              },
              updated_at: nowIso,
            })
            .eq('id', st.id);
          moved += 1;
        }

        await Promise.all([
          syncClassActiveCount(admin, classId),
          syncClassActiveCount(admin, destClassId),
        ]);

        return NextResponse.json({
          ok: moved > 0,
          operation,
          affected: moved,
          errors,
          message: `Moved ${moved} student${moved === 1 ? '' : 's'} to ${destCls.name}.`,
        });
      }

      return NextResponse.json({ error: 'Unsupported cohort hygiene operation.' }, { status: 400 });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Unexpected error' }, { status: 500 });
  }
}

/**
 * PATCH /api/classes/[id]/intake
 * Fast inline edit of a student's Full Name, Grade, or optional Parent Phone
 * right from the Digital Class Intake Sheet.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: classId } = await context.params;
    const auth = await authorizeStaffForClass(classId);
    if ('error' in auth) return auth.error;
    const { admin, caller, cls, schoolName, classEnrollmentType } = auth;

    const body = await request.json().catch(() => ({}));
    const studentId = String(body?.student_id || '').trim();
    if (!studentId) {
      return NextResponse.json({ error: 'student_id is required.' }, { status: 400 });
    }

    const { data: portal } = await admin
      .from('portal_users')
      .select('id, full_name, email, grade, class_id, school_id, metadata')
      .eq('id', studentId)
      .eq('role', 'student')
      .single();
    // Staff of one class may not change a learner of another school.
    if (!portal || (portal.class_id !== classId && (!cls.school_id || portal.school_id !== cls.school_id))) {
      return NextResponse.json({ error: 'Student not found.' }, { status: 404 });
    }

    const nowIso = new Date().toISOString();
    const currentSession = currentAcademicPeriod().periodLabel;
    const meta = (portal.metadata && typeof portal.metadata === 'object' ? portal.metadata : {}) as Record<string, any>;
    const nextMeta: Record<string, any> = {
      ...meta,
      confirmed_session: currentSession,
    };

    const portalPatch: Record<string, any> = { updated_at: nowIso };
    const studentPatch: Record<string, any> = {};

    if (typeof body.full_name === 'string' && body.full_name.trim().length >= 2) {
      const cleaned = cleanStudentName(body.full_name);
      portalPatch.full_name = cleaned;
      studentPatch.full_name = cleaned;
      studentPatch.name = cleaned;
    }
    if (typeof body.grade === 'string' && body.grade.trim()) {
      const g = cleanGrade(body.grade) || body.grade.trim();
      portalPatch.grade = g;
      studentPatch.grade = g;
      studentPatch.grade_level = g;
    }
    if (typeof body.parent_phone === 'string') {
      const normalized = normalizePhoneInput(body.parent_phone);
      if (!phonesMatch(normalized, meta.parent_phone) && await isParentCaptured(admin, studentId)) {
        return NextResponse.json(
          { error: "This parent has already confirmed their details. Change the number on the parent's own record." },
          { status: 409 },
        );
      }
      nextMeta.parent_phone = normalized || null;
      if (normalized) nextMeta.parent_phone_source = 'class_intake';
      studentPatch.parent_phone = normalized || null;
    }

    portalPatch.metadata = nextMeta;
    await admin.from('portal_users').update(portalPatch).eq('id', studentId);

    const { data: studentRow } = await admin
      .from('students')
      .select('id')
      .eq('user_id', studentId)
      .maybeSingle();

    if (studentRow) {
      if (Object.keys(studentPatch).length > 0) {
        await admin.from('students').update(studentPatch).eq('id', studentRow.id);
      }
    } else {
      const { error: recordError } = await admin.from('students').insert({
        user_id: studentId,
        name: portalPatch.full_name || portal.full_name,
        full_name: portalPatch.full_name || portal.full_name,
        email: portal.email,
        school_id: cls.school_id,
        school_name: schoolName,
        current_class: cls.name,
        grade: portalPatch.grade || portal.grade,
        grade_level: portalPatch.grade || portal.grade,
        parent_phone: studentPatch.parent_phone ?? null,
        status: 'approved',
        created_by: caller.id,
      } as any);
        if (recordError) console.error('[class-intake] student record not saved:', recordError.message);
    }

    return NextResponse.json({
      ok: true,
      student_id: studentId,
      parent_phone: nextMeta.parent_phone ?? null,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Unexpected error' }, { status: 500 });
  }
}
