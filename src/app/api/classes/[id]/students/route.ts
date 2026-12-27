import { familyOptionsFor } from '@/lib/parents/sibling-links';
import { formParentOptionsFor } from '@/lib/parents/form-parents';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { NextRequest, NextResponse } from 'next/server';
import { createClient as createSupabase } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { reportCoverageForStudents, currentAcademicPeriod } from '@/lib/reports/coverage';
import {
  classifyStudentSessionStatus,
  getSessionBoundary,
  partitionStudentsBySession,
  shouldReplaceRosterRow,
} from '@/lib/academic/session-scope';
import { isReportIndicatorEnabled, isPasteClaimEnabled } from '@/lib/server/app-settings';
import { generateTempPassword, normalizeRillcodTempPassword } from '@/lib/utils/password';
import { archivePortalCredential } from '@/lib/credentials/archive-registration-result';
import { inferCanonicalEnrollmentTypeForClass } from '@/lib/academic/enrollment-type';

export const dynamic = 'force-dynamic';

function adminClient() {
  return createSupabase(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

// GET /api/classes/[id]/students
// Returns all students enrolled in this class, with school-boundary enforcement
// and safe auto-heal for stale/missing class_id assignments.
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: classId } = await context.params;
    // Light mode (?light=1) skips the report-coverage/indicator enrichment — used by the
    // Transfer screen, which only needs id/name/section, so roster loads are noticeably faster.
    const light = new URL(_request.url).searchParams.get('light') === '1';
    const admin = adminClient();
    const serverSupabase = await createServerClient();

    // ── Auth ────────────────────────────────────────────────────────────────
    const { data: { user }, error: authErr } = await serverSupabase.auth.getUser();
    if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { data: caller } = await admin
      .from('portal_users')
      .select('role, id, school_id')
      .eq('id', user.id)
      .single();

    if (!caller || !['admin', 'teacher', 'school'].includes(caller.role)) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }

    // ── Fetch class ──────────────────────────────────────────────────────────
    const { data: cls, error: clsErr } = await admin
      .from('classes')
      .select('name, max_students, current_students, program_id, school_id, term_id, academic_offerings(enrollment_type)')
      .eq('id', classId)
      .single();

    if (clsErr || !cls) return NextResponse.json({ error: 'Class not found' }, { status: 404 });

    // ── School/class access guard ────────────────────────────────────────────
    // school role: must match class's school
    if (caller.role === 'school' && cls.school_id && caller.school_id !== cls.school_id) {
      return NextResponse.json({ error: 'Access denied: class is outside your school scope' }, { status: 403 });
    }
    // teacher role: must be assigned to the class's school
    if (caller.role === 'teacher' && cls.school_id) {
      const { data: ts } = await admin
        .from('teacher_schools')
        .select('school_id')
        .eq('teacher_id', caller.id)
        .eq('school_id', cls.school_id)
        .maybeSingle();
      const primaryMatch = caller.school_id === cls.school_id;
      if (!primaryMatch && !ts) {
        return NextResponse.json({ error: 'Access denied: you are not assigned to this class\'s school' }, { status: 403 });
      }
    }

    // Read all roster history for this class across terms so we can accurately
    // resolve the latest action per student (active vs withdrawn/reinstated)
    // without silently re-adding withdrawn or moved learners.
    const rosterQuery = (admin as any)
      .from('class_term_rosters')
      .select('id, student_id, class_id, status, started_at, ended_at, reinstated_at, term_id')
      .eq('class_id', classId);

    const [directResult, rosterResult] = await Promise.all([
      admin
        .from('portal_users')
        .select('id, full_name, email, school_id, school_name, section_class, grade, gender, date_of_birth, class_id, enrollment_type, created_at, metadata')
        .eq('class_id', classId)
        .eq('role', 'student')
        .neq('is_active', false)
        .neq('is_deleted', true)
        .order('full_name'),
      allRows(rosterQuery),
    ]);
    const { data: directStudents, error: directErr } = directResult;
    if (directErr) return NextResponse.json({ error: directErr.message }, { status: 500 });
    if (rosterResult.error) {
      console.warn('[class_term_rosters] unable to enrich class roster', rosterResult.error);
    }
    const rosterRows: any[] = !rosterResult.error && Array.isArray(rosterResult.data)
      ? rosterResult.data
      : [];

    // Settings, current-count verification and the reporting period do not
    // depend on the profile enrichment below. Start them now so opening the
    // roster does not pay for those reads one after another.
    const academicPeriod = currentAcademicPeriod();
    const rosterSettingsPromise: Promise<[boolean, boolean]> = light
      ? Promise.resolve([false, false])
      : Promise.all([
          isReportIndicatorEnabled(admin),
          isPasteClaimEnabled(admin),
        ]);
    const canonicalTermPromise = light
      ? Promise.resolve({ data: null as { id?: string } | null })
      : Promise.resolve(
          admin
            .from('academic_terms')
            .select('id')
            .eq('term_label', academicPeriod.termLabel)
            .eq('academic_year', academicPeriod.periodLabel)
            .maybeSingle(),
        );

    // Resolve the most recent roster action per student in this class.
    // A newer 'withdrawn' row (with ended_at) MUST win over an older 3rd-term 'active' row!
    const rosterByStudent = new Map<string, any>();
    for (const row of rosterRows) {
      if (!row?.student_id) continue;
      const prev = rosterByStudent.get(row.student_id);
      if (shouldReplaceRosterRow(prev, row, classId)) {
        rosterByStudent.set(row.student_id, row);
      }
    }

    let students = (directStudents ?? []).map((student: any) => {
      const roster = rosterByStudent.get(student.id);
      return {
        ...student,
        roster_status: roster?.status ?? 'active',
        roster_started_at: roster?.started_at ?? null,
        roster_ended_at: roster?.ended_at ?? null,
        is_current_term_active: (roster?.status ?? 'active') === 'active',
      };
    });

    // A programme or online class also holds learners whose home is another class. They sit on its register only.
    const kind = [(cls as any).academic_offerings].flat()[0]?.enrollment_type;
    if (['special', 'online'].includes(kind)) {
      const homeIds = new Set((directStudents ?? []).map((student: any) => student.id));
      const besideIds = [...rosterByStudent.values()].filter((row: any) => row.status === 'active' && !homeIds.has(row.student_id)).map((row: any) => row.student_id);
      const { data: beside, error: besideError } = await fetchRowsByIds<any>(besideIds, (ids) => admin
        .from('portal_users')
        .select('id, full_name, email, school_id, school_name, section_class, grade, gender, date_of_birth, class_id, enrollment_type, created_at, metadata')
        .in('id', ids).eq('role', 'student').neq('is_active', false).neq('is_deleted', true));
      if (besideError) return NextResponse.json({ error: besideError.message }, { status: 500 });
      students = [...students, ...(beside ?? []).map((student: any) => {
        const roster = rosterByStudent.get(student.id);
        return {
          ...student,
          home_class: student.section_class ?? student.school_name ?? null,
          roster_status: 'active',
          roster_started_at: roster?.started_at ?? null,
          roster_ended_at: null,
          is_current_term_active: true,
        };
      })].sort((a: any, b: any) => String(a.full_name || '').localeCompare(String(b.full_name || '')));
    }

    // Separate students whose latest roster row in this class is withdrawn/inactive
    // even if portal_users.class_id still points to this class.
    const withdrawnDirectStudents = students.filter((s: any) => !s.is_current_term_active);
    students = students.filter((s: any) => s.is_current_term_active);

    let formerStudents: any[] = [...withdrawnDirectStudents];
    const currentAndWithdrawnDirectIds = new Set([
      ...students.map((s: any) => s.id),
      ...withdrawnDirectStudents.map((s: any) => s.id),
    ]);
    const inactiveIds = Array.from(rosterByStudent.values())
      .filter((row: any) => row.status !== 'active' && !currentAndWithdrawnDirectIds.has(row.student_id))
      .map((row: any) => row.student_id)
      .filter(Boolean);
    if (inactiveIds.length > 0) {
      const { data: inactiveProfiles, error: inactiveError } = await admin
        .from('portal_users')
        .select('id, full_name, email, school_id, school_name, section_class, grade, class_id, created_at, metadata')
        .in('id', inactiveIds)
        .eq('role', 'student')
        .order('full_name');
      if (inactiveError) {
        console.warn('[class_term_rosters] former student profiles unavailable', inactiveError);
      }
      // Do not show students in "Former / Withdrawn" if they were promoted or moved
      // to another active class (student.class_id && student.class_id !== classId).
      const trueFormerProfiles = (inactiveProfiles ?? []).filter(
        (student: any) => !student.class_id || student.class_id === classId,
      );
      formerStudents.push(
        ...trueFormerProfiles.map((student: any) => {
          const roster = rosterByStudent.get(student.id);
          return {
            ...student,
            roster_status: roster?.status ?? 'withdrawn',
            roster_started_at: roster?.started_at ?? null,
            roster_ended_at: roster?.ended_at ?? null,
            is_current_term_active: false,
          };
        }),
      );
      formerStudents.sort((a: any, b: any) =>
        String(a.full_name || '').localeCompare(String(b.full_name || '')),
      );
    }

    // ── Progress-report status per student — flags who still needs a published report THIS
    // term (the "needs attention" indicator). Term-scoped so a prior-term report doesn't hide
    // a missing current one. ──
    const allRosterIds = [
      ...students.map((s: any) => s.id),
      ...formerStudents.map((s: any) => s.id),
    ].filter(Boolean);
    const [[reportIndicatorEnabled, pasteClaimEnabled], canonicalTermResult] =
      await Promise.all([rosterSettingsPromise, canonicalTermPromise]);

    // ── Enrich with Parent Contact / Verification status & Canonical Session Isolation ──
    const canonicalTermId = (canonicalTermResult.data as { id?: string } | null)?.id ?? null;
    const sessionBoundary = getSessionBoundary(academicPeriod.periodLabel);
    const currentSessionLabel = sessionBoundary.periodLabel;
    const requestedSessionScope = new URL(_request.url).searchParams.get('session_scope');
    const classEnrollmentType = inferCanonicalEnrollmentTypeForClass({
      academicOfferings: (cls as any).academic_offerings,
      className: cls.name,
      schoolId: cls.school_id,
    });

    // Always stamp session_status on every student (even in ?light=1 mode) so header pills,
    // transfer lists, and quick-pick summaries always distinguish confirmed vs 3rd-term.
    const stampSessionStatus = (s: any) => {
      const meta = (s.metadata && typeof s.metadata === 'object' ? s.metadata : {}) as Record<string, any>;
      const confirmedSession = String(meta.confirmed_session || '').trim() || null;
      const roster = rosterByStudent.get(s.id);
      const sessionStatus = classifyStudentSessionStatus(
        s,
        roster
          ? {
              status: roster.status ?? null,
              term_id: roster.term_id ?? null,
              started_at: roster.reinstated_at ?? roster.started_at ?? null,
            }
          : null,
        {
          canonicalTermId,
          boundary: sessionBoundary,
          classEnrollmentType,
        },
      );
      return {
        ...s,
        confirmed_session: confirmedSession,
        session_status: sessionStatus,
        is_current_term_active: s.is_current_term_active !== false && sessionStatus !== 'withdrawn',
      };
    };
    students = students.map(stampSessionStatus);
    formerStudents = formerStudents.map(stampSessionStatus);

    if (!light && allRosterIds.length > 0) {
      const { data: studentRows } = await admin
        .from('students')
        .select('id, user_id, parent_name, parent_phone, parent_email')
        .in('user_id', allRosterIds);
      const studentRowByUserId = new Map<string, any>();
      const studentTableIds: string[] = [];
      for (const row of studentRows ?? []) {
        if ((row as any).user_id) {
          studentRowByUserId.set((row as any).user_id, row);
          if ((row as any).id) studentTableIds.push((row as any).id);
        }
      }
      const verifiedStudentTableIds = new Set<string>();
      if (studentTableIds.length > 0) {
        const { data: parentLinks } = await admin
          .from('parent_student_links')
          .select('student_id, verified_by_parent_at')
          .in('student_id', studentTableIds);
        for (const link of parentLinks ?? []) {
          if ((link as any).student_id) {
            verifiedStudentTableIds.add((link as any).student_id);
          }
        }
      }

      // Brothers and sisters: ask staff once instead of leaving the learner without a parent.
      const withoutParent = students.filter((s: any) => {
        const st = studentRowByUserId.get(s.id);
        return !(st?.id && verifiedStudentTableIds.has(st.id));
      });
      let family: Awaited<ReturnType<typeof familyOptionsFor>> = new Map();
      if (cls.school_id && withoutParent.length > 0) {
        const [relatives, onForms] = await Promise.all([
          familyOptionsFor(admin, cls.school_id, withoutParent as any[]).catch(() => new Map()),
          formParentOptionsFor(admin, cls.school_id, withoutParent as any[]).catch(() => new Map()),
        ]);
        // A parent who named the child is a better answer than a shared surname.
        family = new Map([...relatives, ...onForms]);
      }

      const enrichContact = (s: any) => {
        const meta = (s.metadata && typeof s.metadata === 'object' ? s.metadata : {}) as Record<string, any>;
        const st = studentRowByUserId.get(s.id);
        const parentPhone = String(st?.parent_phone || meta.parent_phone || '').trim() || null;
        const parentName = String(st?.parent_name || meta.parent_name || '').trim() || null;
        const parentVerified = Boolean(st?.id && verifiedStudentTableIds.has(st.id));
        return {
          ...s,
          parent_phone: parentPhone,
          parent_name: parentName,
          parent_verified: parentVerified,
          family_options: family.get(s.id) ?? [],
          parent_phone_source: String(meta.parent_phone_source || '').trim() || null,
          parent_email: String(st?.parent_email || '').trim() || null,
        };
      };
      students = students.map(enrichContact);
      formerStudents = formerStudents.map(enrichContact);
    }

    const sessionPartition = partitionStudentsBySession(students as any[]);
    if (requestedSessionScope === 'current') {
      students = sessionPartition.currentSession as typeof students;
    }

    // ?with_reports=1 (class ID-card / RC roster screen) always needs report status,
    // even when the roster indicator setting is switched off.
    const forceReports = new URL(_request.url).searchParams.get('with_reports') === '1';
    if (reportIndicatorEnabled || forceReports) {
      const { published: publishedSet, drafted: draftedSet } = await reportCoverageForStudents(admin, allRosterIds, {
        ...academicPeriod,
        termId: canonicalTermId,
      });
      const withReport = (s: any) => ({
        ...s,
        has_published_report: publishedSet.has(s.id),
        has_draft_report: draftedSet.has(s.id),
        report_term: academicPeriod.termLabel,
        report_period: academicPeriod.periodLabel,
      });
      students = students.map(withReport);
      formerStudents = formerStudents.map(withReport);
    }

    // ?with_credentials=1 attaches the latest archived temp password from registration_results
    // so teachers can print a single unified sheet (Email + Password + RC Code) per class.
    const withCredentials = new URL(_request.url).searchParams.get('with_credentials') === '1';
    if (withCredentials) {
      const emails = [...new Set(
        [...students, ...formerStudents]
          .map((s: any) => String(s.email || '').trim().toLowerCase())
          .filter(Boolean),
      )];
      if (emails.length > 0) {
        const { data: credRows } = await admin
          .from('registration_results')
          .select('email, password, created_at')
          .in('email', emails)
          .order('created_at', { ascending: false });
        const passByEmail = new Map<string, string>();
        for (const row of credRows ?? []) {
          const em = String((row as any).email || '').trim().toLowerCase();
          const pw = normalizeRillcodTempPassword((row as any).password);
          if (em && pw && !passByEmail.has(em)) passByEmail.set(em, pw);
        }
        const attachCred = (s: any) => ({
          ...s,
          temp_password: passByEmail.get(String(s.email || '').trim().toLowerCase()) ?? null,
        });
        students = students.map(attachCred);
        formerStudents = formerStudents.map(attachCred);
      }
    }

    const actualCount = sessionPartition.currentSession.length;

    return NextResponse.json(
      {
        students,
        former_students: formerStudents,
        roster: {
          active: students.filter((student: any) => student.is_current_term_active !== false).length,
          inactive: formerStudents.length + students.filter((student: any) => student.is_current_term_active === false).length,
          term_id: cls.term_id ?? null,
        },
        max_students: cls.max_students,
        total: actualCount,
        current_session: currentSessionLabel,
        current_term: academicPeriod.termLabel,
        session_summary: {
          current_session: currentSessionLabel,
          previous_session: sessionBoundary.previousPeriodLabel,
          confirmed_count: sessionPartition.currentSession.length,
          carryover_count: sessionPartition.carryoverUnconfirmed.length,
          withdrawn_count: formerStudents.length + sessionPartition.withdrawn.length,
        },
        report_indicator_enabled: reportIndicatorEnabled,
        paste_claim_enabled: pasteClaimEnabled,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}

// POST /api/classes/[id]/students
// { action: 'normalize_credentials', studentIds?: string[], includeMissingPasswords?: boolean }
// Repairs legacy @student.rillcod.com emails to firstname123@rillcod.com + rillcod@XXXX
// and optionally provisions rillcod@XXXX passwords for students without an archived password.
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: classId } = await context.params;
    const admin = adminClient();
    const serverSupabase = await createServerClient();

    const { data: { user }, error: authErr } = await serverSupabase.auth.getUser();
    if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { data: caller } = await admin
      .from('portal_users')
      .select('role, id, school_id')
      .eq('id', user.id)
      .single();
    if (!caller || !['admin', 'teacher', 'school'].includes(caller.role)) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }

    const { data: cls } = await admin
      .from('classes')
      .select('id, name, school_id')
      .eq('id', classId)
      .single();
    if (!cls) return NextResponse.json({ error: 'Class not found' }, { status: 404 });

    if (caller.role === 'school' && cls.school_id && caller.school_id !== cls.school_id) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }
    if (caller.role === 'teacher' && cls.school_id) {
      const { data: ts } = await admin
        .from('teacher_schools')
        .select('school_id')
        .eq('teacher_id', caller.id)
        .eq('school_id', cls.school_id)
        .maybeSingle();
      if (caller.school_id !== cls.school_id && !ts) {
        return NextResponse.json({ error: 'Access denied' }, { status: 403 });
      }
    }

    const body = await request.json().catch(() => ({}));
    if (body?.action !== 'normalize_credentials' && body?.action !== 'sync_class_logins') {
      return NextResponse.json({ error: 'Unsupported action' }, { status: 400 });
    }
    const targetIds: string[] = Array.isArray(body?.studentIds) ? body.studentIds : [];
    const includeMissingPasswords = body?.includeMissingPasswords === true;
    const syncAllAuthPasswords = body?.action === 'sync_class_logins';

    let q = admin
      .from('portal_users')
      .select('id, full_name, email, school_id, school_name')
      .eq('class_id', classId)
      .eq('role', 'student')
      .or('is_deleted.eq.false,is_deleted.is.null');
    if (targetIds.length > 0) q = q.in('id', targetIds);
    const { data: classStudents } = await allRows(q);

    const candidates = (classStudents ?? []) as Array<{
      id: string;
      full_name: string | null;
      email: string | null;
      school_id: string | null;
      school_name: string | null;
    }>;

    // Check which students already have archived credentials (newest first)
    const existingEmails = candidates.map((s) => String(s.email || '').trim().toLowerCase()).filter(Boolean);
    const { data: existingCreds } = existingEmails.length > 0
      ? await admin
          .from('registration_results')
          .select('email, password, created_at')
          .in('email', existingEmails)
          .order('created_at', { ascending: false })
      : { data: [] as any[] };
    const archivedPassByEmail = new Map<string, string>();
    for (const r of existingCreds ?? []) {
      const em = String(r.email || '').trim().toLowerCase();
      const pw = String(r.password || '').trim();
      if (em && pw && !archivedPassByEmail.has(em)) {
        archivedPassByEmail.set(em, pw);
      }
    }

    const fixed: Array<{ id: string; full_name: string; old_email: string; email: string; password: string }> = [];
    const errors: Array<{ id: string; full_name: string; error: string }> = [];

    for (const stu of candidates) {
      const oldEmail = String(stu.email || '').trim().toLowerCase();
      const hasLegacyEmail = oldEmail.endsWith('@student.rillcod.com');
      const existingArchivedPw = archivedPassByEmail.get(oldEmail) || '';
      const needsPass = includeMissingPasswords && !existingArchivedPw;
      if (!syncAllAuthPasswords && !hasLegacyEmail && !needsPass) continue;

      const fullName = (stu.full_name || 'Student').trim();
      let newEmail = oldEmail;
      if (hasLegacyEmail) {
        const firstNamePart = (fullName.split(/\s+/)[0] || 'student')
          .toLowerCase()
          .replace(/[^a-z]/g, '')
          .slice(0, 18) || 'student';
        let chosen = '';
        for (let attempt = 0; attempt < 6; attempt++) {
          const digits = 100 + Math.floor(Math.random() * 900);
          const candidate = `${firstNamePart}${digits}@rillcod.com`;
          const { data: taken } = await admin.from('portal_users').select('id').eq('email', candidate).maybeSingle();
          if (!taken) {
            chosen = candidate;
            break;
          }
        }
        newEmail = chosen || `${firstNamePart}${1000 + Math.floor(Math.random() * 9000)}@rillcod.com`;
      }

      // When syncing existing logins, reuse their archived password (upgrading legacy `rillcod@XXXX` to `Rillcod@XXXX`) so printed sheets immediately work!
      const normalizedExistingPw = normalizeRillcodTempPassword(existingArchivedPw);
      const newPassword = (syncAllAuthPasswords && !hasLegacyEmail && normalizedExistingPw.length >= 6)
        ? normalizedExistingPw
        : generateTempPassword();
      let authErrMsg: string | null = null;
      const { error: authUpdateErr } = await admin.auth.admin.updateUserById(stu.id, {
        ...(newEmail ? { email: newEmail } : {}),
        password: newPassword,
        email_confirm: true,
        ban_duration: 'none',
      });
      if (authUpdateErr) {
        // Auto-heal orphaned portal_users rows whose auth.users record is missing
        if (/not found/i.test(authUpdateErr.message || '') && newEmail) {
          const { error: recreateErr } = await admin.auth.admin.createUser({
            id: stu.id,
            email: newEmail,
            password: newPassword,
            email_confirm: true,
            user_metadata: { full_name: fullName, role: 'student' },
          });
          if (recreateErr) authErrMsg = recreateErr.message;
        } else {
          authErrMsg = authUpdateErr.message;
        }
      }
      if (authErrMsg) {
        errors.push({ id: stu.id, full_name: fullName, error: authErrMsg });
        continue;
      }

      await admin
        .from('portal_users')
        .update({ is_active: true, ...(newEmail ? { email: newEmail } : {}) })
        .eq('id', stu.id);
      if (hasLegacyEmail) {
        await admin.from('students').update({ student_email: newEmail }).eq('user_id', stu.id);
      }

      await archivePortalCredential(admin as any, {
        schoolId: stu.school_id ?? cls.school_id ?? null,
        schoolName: stu.school_name ?? null,
        fullName,
        email: newEmail,
        password: newPassword,
        className: cls.name,
        batchLabel: `Class Roster · ${cls.name}`,
        status: 'created',
      });

      fixed.push({ id: stu.id, full_name: fullName, old_email: oldEmail, email: newEmail, password: newPassword });
    }

    return NextResponse.json({
      success: true,
      fixed_count: fixed.length,
      fixed,
      errors,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}
