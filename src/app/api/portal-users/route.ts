import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { permanentWipePortalUsers } from '@/lib/students/permanent-wipe';
import { isTeacherIsolationOn } from '@/lib/server/teacher-scope';
import { getTeacherClassScope } from '@/lib/server/teacher-class-scope';
import { SELECT } from '@/lib/supabase/embed-hints';
import { allRows, fetchAllSupabaseRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { preparePortalStructure } from '@/lib/portal/ensure-structure';
import { getProtectedAcademicEvidence, protectedAcademicEvidenceMessage } from '@/lib/students/protected-academic-evidence';
import { logAudit } from '@/lib/audit/log';
import { z } from 'zod';
import { requireSupabaseResult } from '@/lib/supabase/require-result';
import {
  classifyStudentSessionStatus,
  getSessionBoundary,
  shouldReplaceRosterRow,
} from '@/lib/academic/session-scope';

const NO_MATCH_UUID = '00000000-0000-0000-0000-000000000000';

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

// GET /api/portal-users — admin/staff only, returns portal users (bypasses RLS)
// Query params:
//   role=student|teacher|...  — filter by role (optional)
//   scoped=true               — apply caller's school scoping (for teacher listing own students)
//   limit=500                 — optional capped list size for heavy pages (max 2000)
//                               When omitted, all matching rows are fetched via pagination.
export async function GET(request: NextRequest) {
  try {
    const supabase = await createServerClient();
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const admin = adminClient();
    const { data: caller } = await admin
      .from('portal_users')
      .select('role, id, school_id, school_name')
      .eq('id', user.id)
      .single();
    if (!caller || !['admin', 'teacher', 'school'].includes(caller.role)) {
      return NextResponse.json({ error: 'Staff access required' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const roleFilter = searchParams.get('role');      // e.g. 'student'
    const classFilter = searchParams.get('class_id'); // e.g. UUID
    const scoped = searchParams.get('scoped') === 'true'; // apply school scoping
    const includeDeleted = searchParams.get('include_deleted') === 'true';
    const deletedOnly = searchParams.get('deleted_only') === 'true';
    const limitParam = Number(searchParams.get('limit') ?? 0);
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 2000) : null;

    if (includeDeleted || deletedOnly) {
      if (caller.role === 'school') {
        return NextResponse.json({ error: 'School accounts cannot list hidden users' }, { status: 403 });
      }
      if (caller.role === 'teacher' && roleFilter !== 'student') {
        return NextResponse.json({ error: 'Teachers can only view hidden student accounts' }, { status: 403 });
      }
    }

    let query = admin
      .from('portal_users')
      .select(SELECT.portalUsersListWithClass)
      .order('full_name');

    if (deletedOnly) {
      query = query.eq('is_deleted', true) as typeof query;
    } else if (!includeDeleted) {
      query = query.eq('is_deleted', false) as typeof query;
    }

    if (roleFilter) query = query.eq('role', roleFilter) as any;
    if (classFilter) query = query.eq('class_id', classFilter) as any;

    // Teachers and school managers are always campus-scoped. Only admins see the global list.
    // (`scoped=true` remains accepted for backwards-compatible clients.)
    const applySchoolScope = caller.role === 'school' || caller.role === 'teacher';
    let scopedIds: string[] | null = null;
    if (caller.role === 'school' && !caller.school_id) {
      return NextResponse.json({ data: [], total: 0 });
    }

    if (applySchoolScope && caller.role !== 'admin') {
      if (caller.role === 'teacher') {
        // Class-privacy: when isolation is ON, a teacher sees students in owned/unowned
        // classes (+ students they authored reports for), never the whole school.
        const isolated = await isTeacherIsolationOn(admin);
        // Shared isolation boundary: owned classes plus unowned classes in assigned schools.
        const classScope = await getTeacherClassScope(admin, caller.id, caller.school_id, !isolated);
        const assignedIds = classScope.assignedSchoolIds;
        const myClassIds = classScope.classIds;
        const myClassNames = classScope.classNames;

        if (assignedIds.length === 0) return NextResponse.json({ data: [] });

        // Always include students this teacher has authored reports for — ensures
        // visibility is preserved even when students are moved to another class
        // (e.g. after a class reshuffle overwrites class_id on portal_users).
        const { data: authoredReports } = await allRows(admin
          .from('student_progress_reports')
          .select('student_id')
          .eq('teacher_id', caller.id)
          .not('student_id', 'is', null));
        const reportedStudentIds = new Set<string>(
          (authoredReports ?? []).map((r: any) => r.student_id).filter(Boolean)
        );

        if (myClassIds.length > 0) {
          // Collect student IDs: class_id primary + section_class fallback
          const studentIdSet = new Set<string>();
          const { data: direct } = await allRows(admin
            .from('portal_users').select('id').in('class_id', myClassIds).eq('role', 'student'));
          (direct ?? []).forEach((s: any) => studentIdSet.add(s.id));

          if (myClassNames.length > 0) {
            const { data: fallback } = await allRows(admin
              .from('portal_users').select('id')
              .in('section_class', myClassNames)
              .in('school_id', assignedIds)
              .is('class_id', null)
              .eq('role', 'student'));
            (fallback ?? []).forEach((s: any) => studentIdSet.add(s.id));
          }

          // Also add students this teacher has authored reports for
          reportedStudentIds.forEach((id) => studentIdSet.add(id));

          const studentIds = Array.from(studentIdSet);
          if (studentIds.length > 0) {
            // Applied in parts when the rows are read: a teacher with several
            // hundred past and present learners overflows a single request.
            scopedIds = studentIds;
          } else if (!isolated) {
            // Classes exist but no students yet — scope to school so teacher can see all
            query = query.in('school_id', assignedIds) as any;
          } else {
            // Isolation on: nothing to show (no students in the teacher's own classes)
            query = query.in('id', [NO_MATCH_UUID]) as any;
          }
        } else if (isolated) {
          // Isolation on with no personal classes → only students this teacher authored
          // reports for; otherwise nothing (never the whole school).
          const ids = Array.from(reportedStudentIds);
          scopedIds = ids.length ? ids : [NO_MATCH_UUID];
        } else {
          // No personal classes set up — fall back to school-level scoping.
          // Also include any report-authored students not captured by school scope.
          const { data: schoolNames } = await admin.from('schools').select('name').in('id', assignedIds);
          const names = (schoolNames ?? []).map((s: any) => s.name).filter(Boolean);
          const idFilter = assignedIds.length > 0 ? `school_id.in.(${assignedIds.join(',')})` : '';
          const nameFilters = names.map((n: string) => `school_name.eq.${JSON.stringify(n)}`).join(',');
          const reportedFilter = reportedStudentIds.size > 0 ? `id.in.(${Array.from(reportedStudentIds).join(',')})` : '';
          const orFilter = [idFilter, nameFilters, reportedFilter].filter(Boolean).join(',');
          if (orFilter) query = query.or(orFilter) as any;
        }
      } else {
        // School role: scope to their school
        const schoolIds: string[] = [];
        if (caller.school_id) schoolIds.push(caller.school_id);

        if (schoolIds.length > 0) {
          const { data: schoolNames } = await admin
            .from('schools')
            .select('name')
            .in('id', schoolIds);
          const names = (schoolNames ?? []).map((s: any) => s.name).filter(Boolean);

          if (names.length > 0) {
            const nameFilters = names.map((n: string) => `school_name.eq.${JSON.stringify(n)}`).join(',');
            const idFilter = `school_id.in.(${schoolIds.join(',')})`;
            query = query.or(`${idFilter},${nameFilters}`) as any;
          } else {
            query = query.in('school_id', schoolIds) as any;
          }
        }
      }
    }

    if (limit && !scopedIds) query = query.limit(limit) as any;

    let rows: any[] = [];
    let loadError: { message: string } | null = null;

    if (scopedIds) {
      const inScope = await fetchRowsByIds<any>(scopedIds, (ids) => {
        let part = admin.from('portal_users').select(SELECT.portalUsersListWithClass).in('id', ids);
        if (deletedOnly) part = part.eq('is_deleted', true) as typeof part;
        else if (!includeDeleted) part = part.eq('is_deleted', false) as typeof part;
        if (roleFilter) part = part.eq('role', roleFilter) as typeof part;
        if (classFilter) part = part.eq('class_id', classFilter) as typeof part;
        return part;
      });
      rows = inScope.data.sort((a, b) => String(a.full_name ?? '').localeCompare(String(b.full_name ?? '')));
      if (limit) rows = rows.slice(0, limit);
      loadError = inScope.error;
    } else if (limit) {
      const { data, error } = await query;
      rows = data ?? [];
      loadError = error;
    } else {
      const paged = await fetchAllSupabaseRows<any>((from, to) => query.range(from, to));
      rows = paged.data;
      loadError = paged.error;
    }

    if (loadError) return NextResponse.json({ error: loadError.message }, { status: 500 });

    // The class itself gives the class name; the copy on the person can be from before a rename.
    rows = rows.map((r: any) => (r.role === 'student' && r.classes?.name ? { ...r, section_class: r.classes.name } : r));

    // Attach authoritative canonical session_status ('confirmed_current' | 'carryover_unconfirmed' | 'withdrawn')
    // to every student row so Result Builder, Students Directory, and Card Studio always agree
    // 100% with Class Roster & Accountability (including returning students whose roster started this term).
    const studentRows = rows.filter((r: any) => String(r.role || '').toLowerCase() === 'student');
    if (studentRows.length > 0) {
      const boundary = getSessionBoundary();
      const studentIds = studentRows.map((r: any) => r.id).filter(Boolean) as string[];
      const [{ data: canonicalTerm }, rosterRes] = await Promise.all([
        admin
          .from('academic_terms')
          .select('id')
          .eq('term_label', boundary.termLabel)
          .eq('academic_year', boundary.periodLabel)
          .maybeSingle(),
        (async () => {
          const out: any[] = [];
          for (let i = 0; i < studentIds.length; i += 300) {
            const slice = studentIds.slice(i, i + 300);
            const { data } = await (admin as any)
              .from('class_term_rosters')
              .select('student_id, class_id, status, term_id, started_at, ended_at, reinstated_at')
              .in('student_id', slice);
            if (Array.isArray(data)) out.push(...data);
          }
          return out;
        })(),
      ]);
      const canonicalTermId = (canonicalTerm as { id?: string } | null)?.id ?? null;
      const rosterByStudent = new Map<string, any>();
      const classByStudent = new Map(studentRows.map((r: any) => [r.id, r.class_id]));
      for (const r of rosterRes) {
        if (!r?.student_id) continue;
        const existing = rosterByStudent.get(r.student_id);
        const liveCid = classByStudent.get(r.student_id);
        if (shouldReplaceRosterRow(existing, r, liveCid)) {
          rosterByStudent.set(r.student_id, r);
        }
      }
      rows = rows.map((r: any) => {
        if (String(r.role || '').toLowerCase() !== 'student') return r;
        const ar = rosterByStudent.get(r.id) ?? null;
        const session_status = classifyStudentSessionStatus(
          {
            is_active: r.is_active,
            created_at: r.created_at ?? null,
            metadata: r.metadata ?? null,
          },
          ar
            ? {
                status: ar.status,
                term_id: ar.term_id ?? null,
                started_at: ar.reinstated_at ?? ar.started_at ?? null,
              }
            : null,
          { canonicalTermId, boundary },
        );
        return { ...r, session_status };
      });
    }
    // Opt-in: attach THIS-term progress-report status (?with_reports=1) so lists (card studio,
    // students page) can flag who still needs a published report. Term-scoped for consistency.
    if (searchParams.get('with_reports') === '1' && rows.length) {
      const { isReportIndicatorEnabled } = await import('@/lib/server/app-settings');
      if (await isReportIndicatorEnabled(admin)) {
        const { reportCoverageForStudents, currentAcademicPeriod } = await import('@/lib/reports/coverage');
        const academicPeriod = currentAcademicPeriod();
        const { data: canonicalTerm } = await admin.from('academic_terms').select('id')
          .eq('term_label', academicPeriod.termLabel)
          .eq('academic_year', academicPeriod.periodLabel)
          .maybeSingle();
        const { published, drafted } = await reportCoverageForStudents(admin, rows.map((r: any) => r.id), {
          ...academicPeriod,
          termId: (canonicalTerm as { id?: string } | null)?.id ?? null,
        });
        rows = rows.map((r: any) => ({ ...r, has_published_report: published.has(r.id), has_draft_report: drafted.has(r.id) }));
      }
    }

    if (searchParams.get('with_credentials') === '1' && rows.length) {
      const { normalizeRillcodTempPassword } = await import('@/lib/utils/password');
      const emails = [...new Set(rows.map((r: any) => String(r.email || '').trim().toLowerCase()).filter(Boolean))];
      if (emails.length > 0) {
        const passByEmail = new Map<string, string>();
        for (let i = 0; i < emails.length; i += 400) {
          const slice = emails.slice(i, i + 400);
          const { data: credRows } = await admin
            .from('registration_results')
            .select('email, password, created_at')
            .in('email', slice)
            .order('created_at', { ascending: false });
          for (const c of credRows ?? []) {
            const em = String((c as any).email || '').trim().toLowerCase();
            const pw = normalizeRillcodTempPassword((c as any).password);
            if (em && pw && !passByEmail.has(em)) passByEmail.set(em, pw);
          }
        }
        rows = rows.map((r: any) => ({
          ...r,
          temp_password: passByEmail.get(String(r.email || '').trim().toLowerCase()) ?? null,
        }));
      }
    }

    return NextResponse.json({ data: rows, total: rows.length });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}

// PATCH /api/portal-users
// Batch-update class_id (and optionally school_id) on a list of student profiles.
// Used by classes/add and classes/[id]/edit to assign students to a class.
export async function PATCH(request: NextRequest) {
  try {
    const supabase = await createServerClient();
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { data: caller } = await supabase
      .from('portal_users').select('role, school_id').eq('id', user.id).single();
    if (!caller || !['admin', 'teacher', 'school'].includes(caller.role)) {
      return NextResponse.json({ error: 'Staff access required' }, { status: 403 });
    }

    const parsed = z.object({
      ids: z.array(z.string().uuid()).min(1).max(500),
      update: z.object({ class_id: z.string().uuid().nullable().optional(), school_id: z.string().uuid().nullable().optional() }).strict(),
    }).strict().safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid batch update' }, { status: 400 });
    const ids = [...new Set(parsed.data.ids)];
    const update = parsed.data.update as Record<string, unknown>;

    // Whitelist allowed fields — never let callers set arbitrary columns
    const admin = adminClient();
    const { data: allTargets, error: targetError } = await admin
      .from('portal_users')
      .select('id, full_name, school_id, role')
      .in('id', ids);
    if (targetError) return NextResponse.json({ error: targetError.message }, { status: 500 });
    if ((allTargets ?? []).length !== ids.length) return NextResponse.json({ error: 'One or more selected accounts do not exist.' }, { status: 404 });
    if ((allTargets ?? []).some(target => target.role !== 'student')) {
      return NextResponse.json({ error: 'Class and school batch updates may target student accounts only.' }, { status: 400 });
    }

    // Campus scope: school/teacher may only touch their campus (or schoolless rows to place).
    if (caller.role !== 'admin') {
      const { getTeacherSchoolIds } = await import('@/lib/auth-utils');
      const allowedSchoolIds =
        caller.role === 'teacher'
          ? await getTeacherSchoolIds(user.id, caller.school_id)
          : caller.school_id
            ? [caller.school_id]
            : [];
      if (allowedSchoolIds.length === 0) {
        return NextResponse.json({ error: 'Your account has no school assignment' }, { status: 403 });
      }
      const foreign = (allTargets ?? []).filter(
        (t: { school_id: string | null }) => t.school_id && !allowedSchoolIds.includes(t.school_id),
      );
      if (foreign.length > 0) {
        return NextResponse.json({
          error: `Campus scope violation: ${foreign.length} user(s) belong to another school.`,
          mismatches: foreign.map((m: { full_name: string }) => m.full_name),
        }, { status: 403 });
      }
    }

    const allowed: Record<string, unknown> = {};
    const updatedIds = new Set<string>();

    if ('class_id' in update) {
      const classId = update.class_id as string | null;
      allowed.class_id = classId;

      // ── School boundary guard for class assignment ─────────────────────
      if (classId) {
        const { data: cls } = await admin
          .from('classes')
          .select('school_id, name, academic_offerings(enrollment_type)')
          .eq('id', classId)
          .single();
        const { inferCanonicalEnrollmentTypeForClass } = await import('@/lib/academic/enrollment-type');
        allowed.enrollment_type = inferCanonicalEnrollmentTypeForClass({
          academicOfferings: (cls as any)?.academic_offerings,
          className: cls?.name,
          schoolId: cls?.school_id,
        });
        if (cls?.school_id) {
          if (caller.role !== 'admin') {
            const { getTeacherSchoolIds } = await import('@/lib/auth-utils');
            const allowedSchoolIds =
              caller.role === 'teacher'
                ? await getTeacherSchoolIds(user.id, caller.school_id)
                : caller.school_id
                  ? [caller.school_id]
                  : [];
            if (!allowedSchoolIds.includes(cls.school_id)) {
              return NextResponse.json({ error: 'Cannot assign students to a class outside your school(s)' }, { status: 403 });
            }
          }
          // Sync section_class name + school from class
          allowed.section_class = cls.name;
          allowed.school_id = cls.school_id;
          const { data: schoolRow } = await admin.from('schools').select('name').eq('id', cls.school_id).maybeSingle();
          if (schoolRow?.name) allowed.school_name = schoolRow.name;
          // Completing placement → reactivate
          allowed.is_active = true;

          // Verify students belong to this school (strict guard)
          const { data: students } = await admin.from('portal_users').select('id, full_name, school_id').in('id', ids);
          const mismatches = (students ?? []).filter(s => s.school_id && s.school_id !== cls.school_id);

          if (mismatches.length > 0) {
            return NextResponse.json({
              error: `School boundary violation: ${mismatches.length} student(s) belong to a different school than class "${cls.name}".`,
              mismatches: mismatches.map(m => m.full_name)
            }, { status: 403 });
          }
        }
      } else {
        // Clearing class on active students violates structure — deactivate.
        allowed.section_class = null;
        allowed.is_active = false;
      }
    }

    if ('school_id' in update) {
      allowed.school_id = update.school_id ?? null;
      // Sync school_name so the column stays accurate after refresh
      if (update.school_id) {
        if (caller.role !== 'admin') {
          const { getTeacherSchoolIds } = await import('@/lib/auth-utils');
          const allowedSchoolIds =
            caller.role === 'teacher'
              ? await getTeacherSchoolIds(user.id, caller.school_id)
              : caller.school_id
                ? [caller.school_id]
                : [];
          if (!allowedSchoolIds.includes(update.school_id as string)) {
            return NextResponse.json({ error: 'Cannot move users to another school' }, { status: 403 });
          }
        }
        const { data: schoolRow } = await admin
          .from('schools').select('name').eq('id', update.school_id).single();
        allowed.school_name = schoolRow?.name ?? null;
        // School alone is not enough for students — keep inactive unless class also set AND belongs to new school.
        if (!('class_id' in update) || !update.class_id) {
          const { data: rows } = await admin.from('portal_users').select('id, class_id').in('id', ids).eq('role', 'student');
          const withClass = (rows ?? []).filter((r: { class_id: string | null }) => !!r.class_id);
          const withoutClass = (rows ?? []).filter((r: { class_id: string | null }) => !r.class_id).map((r: { id: string }) => r.id);
          const classIds = withClass.map((r: { class_id: string }) => r.class_id);
          const classSchool = new Map<string, string>();
          if (classIds.length) {
            const { data: classRows } = await admin.from('classes').select('id, school_id').in('id', classIds);
            for (const c of classRows ?? []) {
              if (c.school_id) classSchool.set(c.id, c.school_id);
            }
          }
          const keepActive = withClass
            .filter((r: { class_id: string }) => classSchool.get(r.class_id) === update.school_id)
            .map((r: { id: string }) => r.id);
          const clearClass = withClass
            .filter((r: { class_id: string }) => classSchool.get(r.class_id) !== update.school_id)
            .map((r: { id: string }) => r.id);

          if (keepActive.length) {
            const rows = await requireSupabaseResult(admin.from('portal_users').update({
              school_id: update.school_id,
              school_name: schoolRow?.name ?? null,
              is_active: true,
              updated_at: new Date().toISOString(),
            }).in('id', keepActive).eq('role', 'student').select('id'), 'Move students while retaining valid classes');
            for (const row of rows ?? []) updatedIds.add((row as { id: string }).id);
          }
          if (clearClass.length) {
            const rows = await requireSupabaseResult(admin.from('portal_users').update({
              school_id: update.school_id,
              school_name: schoolRow?.name ?? null,
              class_id: null,
              section_class: null,
              is_active: false,
              updated_at: new Date().toISOString(),
            }).in('id', clearClass).eq('role', 'student').select('id'), 'Move students and clear cross-school classes');
            for (const row of rows ?? []) updatedIds.add((row as { id: string }).id);
          }
          if (withoutClass.length) {
            const rows = await requireSupabaseResult(admin.from('portal_users').update({
              school_id: update.school_id,
              school_name: schoolRow?.name ?? null,
              is_active: false,
              updated_at: new Date().toISOString(),
            }).in('id', withoutClass).eq('role', 'student').select('id'), 'Move students without classes');
            for (const row of rows ?? []) updatedIds.add((row as { id: string }).id);
          }
          // Already applied school updates per-cohort — skip generic update for school fields.
          delete allowed.school_id;
          delete allowed.school_name;
        }
      } else {
        allowed.school_name = null; // clearing school also clears school_name
        allowed.is_active = false;
      }
    }

    if (Object.keys(allowed).length === 0) {
      await logAudit(admin as any, {
        action: 'batch_update_student_structure', actorId: user.id,
        resourceType: 'portal_user', tableName: 'portal_users',
        newValues: { requested_count: ids.length, updated_count: updatedIds.size, fields: Object.keys(update) },
      });
      return NextResponse.json({ updated: updatedIds.size });
    }

    const { data: updatedRows, error } = await admin
      .from('portal_users')
      .update({ ...allowed, updated_at: new Date().toISOString() })
      .in('id', ids)
      .eq('role', 'student')
      .select('id'); // safety: only update students

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    for (const row of updatedRows ?? []) updatedIds.add(row.id);
    await logAudit(admin as any, {
      action: 'batch_update_student_structure', actorId: user.id,
      resourceType: 'portal_user', tableName: 'portal_users',
      newValues: { requested_count: ids.length, updated_count: updatedIds.size, fields: Object.keys(update) },
    });
    return NextResponse.json({ updated: updatedIds.size });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}

// POST /api/portal-users — admin-only create/upsert (structure sealed)
export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerClient();
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const admin = adminClient();
    const { data: caller } = await admin
      .from('portal_users')
      .select('role')
      .eq('id', user.id)
      .single();
    if (!caller || caller.role !== 'admin') {
      return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    }

    const body = await request.json();
    const { id, email, full_name, role, is_active, school_id, school_name, class_id, section_class, grade } = body;

    if (!id || !email || !full_name || !role) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const { isKnownPortalRole } = await import('@/lib/portal/structure');
    if (!isKnownPortalRole(role)) {
      return NextResponse.json({
        error: `Invalid role "${role}". Allowed: admin, teacher, school, parent, student.`,
        code: 'INVALID_ROLE',
      }, { status: 400 });
    }

    const { data: existingById } = await admin
      .from('portal_users')
      .select('id, role')
      .eq('id', id)
      .maybeSingle();
    if (existingById && existingById.role !== role) {
      return NextResponse.json({
        error: `Account already exists as ${existingById.role}. Refuse silent role change via upsert — use an explicit promote/demote flow.`,
        code: 'EMAIL_ROLE_CONFLICT',
      }, { status: 409 });
    }
    const { data: existingByEmail } = await admin
      .from('portal_users')
      .select('id, role')
      .eq('email', String(email).trim().toLowerCase())
      .maybeSingle();
    if (existingByEmail && existingByEmail.id !== id && existingByEmail.role !== role) {
      return NextResponse.json({
        error: `Email already registered as ${existingByEmail.role}.`,
        code: 'EMAIL_ROLE_CONFLICT',
      }, { status: 409 });
    }

    const placed = await preparePortalStructure(admin as any, {
      role,
      schoolId: school_id ?? null,
      schoolName: school_name ?? null,
      classId: class_id ?? null,
      classHints: [section_class],
      grade: grade ?? null,
      wantActive: is_active !== false,
      autoCreateClass: role === 'student',
    });

    if (is_active !== false && !placed.isActive) {
      return NextResponse.json({
        error: placed.error || 'Cannot create an active account without school/class structure.',
      }, { status: 400 });
    }

    let resolvedEnrollmentType: string | undefined;
    if (role === 'student' && (placed.classId || body.enrollment_type || placed.schoolId)) {
      const { resolveClassCanonicalEnrollmentType } = await import('@/lib/academic/enrollment-type');
      resolvedEnrollmentType = await resolveClassCanonicalEnrollmentType(admin as any, placed.classId, {
        schoolId: placed.schoolId,
        schoolName: placed.schoolName,
        className: section_class ?? placed.className,
        fallbackEnrollmentType: body.enrollment_type ?? null,
      });
    }

    const { data, error } = await admin
      .from('portal_users')
      .upsert({
        id,
        email: email.trim().toLowerCase(),
        full_name,
        role,
        school_id: placed.schoolId,
        school_name: placed.schoolName,
        class_id: placed.classId,
        section_class: section_class ?? placed.className,
        ...(resolvedEnrollmentType ? { enrollment_type: resolvedEnrollmentType } : {}),
        is_active: placed.isActive,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'id' })
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (role === 'teacher' && placed.schoolId) {
      await admin.from('teacher_schools').upsert(
        { teacher_id: id, school_id: placed.schoolId },
        { onConflict: 'teacher_id,school_id' },
      );
    }

    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

// DELETE /api/portal-users — bulk hard-delete (admin only)
// Body: { ids: string[], confirmDestroy?: boolean }
export async function DELETE(request: NextRequest) {
  try {
    const supabase = await createServerClient();
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const admin = adminClient();
    const { data: caller } = await admin.from('portal_users').select('role, id, is_active, is_deleted').eq('id', user.id).single();
    if (!caller || caller.role !== 'admin' || caller.is_active === false || caller.is_deleted === true) {
      return NextResponse.json({ error: 'Active admin access required for bulk delete' }, { status: 403 });
    }

    const body = await request.json();
    const { ids, confirmDestroy } = body as { ids?: string[]; confirmDestroy?: boolean };
    if (!Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json({ error: 'ids array is required' }, { status: 400 });
    }
    // Prevent self-deletion
    const safeIds = ids.filter((id: string) => id !== caller.id);
    if (safeIds.length === 0) return NextResponse.json({ error: 'Cannot delete your own account' }, { status: 400 });

    const { data: targets, error: targetError } = await admin.from('portal_users').select('id, role, school_id, email').in('id', safeIds);
    if (targetError) return NextResponse.json({ error: targetError.message }, { status: 500 });

    const protectedAccounts: { id: string; reason: string }[] = [];
    const deletableTargets = [];
    for (const target of targets ?? []) {
      if (target.role === 'student') {
        const evidence = await getProtectedAcademicEvidence(admin, target.id);
        if (evidence.total > 0) {
          protectedAccounts.push({ id: target.id, reason: protectedAcademicEvidenceMessage(evidence) });
          continue;
        }
      }
      deletableTargets.push(target);
    }
    if (deletableTargets.length === 0 && protectedAccounts.length > 0) {
      return NextResponse.json({
        error: 'Selected accounts contain protected academic evidence and cannot be deleted. Archive them instead.',
        code: 'PROTECTED_ACADEMIC_EVIDENCE',
        blocked: protectedAccounts,
      }, { status: 409 });
    }

    if (confirmDestroy !== true && deletableTargets.length > 0) {
      const { getAccountValuables } = await import('@/lib/students/account-valuables');
      const valuableHits: { id: string; email: string | null; summary: string }[] = [];
      for (const t of deletableTargets) {
        const { data: sRow } = await admin.from('students').select('id').eq('user_id', t.id).maybeSingle();
        const valuables = await getAccountValuables(admin, t.id, (sRow as { id?: string } | null)?.id ?? null);
        if (valuables.hasValuables) {
          valuableHits.push({ id: t.id, email: t.email, summary: valuables.summary });
        }
      }
      if (valuableHits.length > 0) {
        return NextResponse.json({
          requiresConfirmation: true,
          error: `${valuableHits.length} account(s) hold paid cards or published reports. Pass confirmDestroy: true to proceed.`,
          valuables: valuableHits,
        }, { status: 409 });
      }
    }

    const { deleted, failed } = await permanentWipePortalUsers(admin, deletableTargets);

    if (failed.length && deleted.length === 0) {
      return NextResponse.json({ error: failed[0].error, failed }, { status: 500 });
    }

    await logAudit(admin as any, {
      action: failed.length || protectedAccounts.length ? 'bulk_delete_users_partial' : 'bulk_delete_users',
      actorId: caller.id,
      resourceType: 'portal_user',
      newValues: {
        requested_count: safeIds.length,
        deleted_count: deleted.length,
        failed_count: failed.length,
        protected_count: protectedAccounts.length,
      },
    });
    return NextResponse.json({ success: failed.length === 0, deleted: deleted.length, failed, blocked: protectedAccounts });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
