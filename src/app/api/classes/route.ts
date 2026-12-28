import { loadStandings } from '@/lib/academic/standing';
import { gradesOf } from '@/lib/classes/place-learner';
import { SCHOOL_VIEW_ONLY } from '@/lib/auth/school-view-only';
import { NextRequest, NextResponse } from 'next/server';
import { classifyStudentSessionStatus, getSessionBoundary, shouldReplaceRosterRow } from '@/lib/academic/session-scope';
import { fetchAllSupabaseRows } from '@/lib/supabase/fetch-all-rows';
import { logAudit } from '@/lib/audit/log';
import { takenOffRegister } from '@/lib/reports/term-students';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { canonicalGrade, buildClassName, parseGrades, formatGradeRange, gradeBand, bandForGrade, parseBandLabel, canonicalTier, cleanClassName, isClosedClass, isSameClassName } from '@/lib/classes/naming';
import { isTeacherIsolationOn } from '@/lib/server/teacher-scope';
import { getTeacherClassScope } from '@/lib/server/teacher-class-scope';
import { selectAutomaticClassTeacher } from '@/lib/classes/teacher-allocation';
import { loadCourseRecommendation } from '@/lib/courses/recommend-server';

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

import { queuePrepareTeaching } from '@/lib/academic/prepare-teaching';

function prepareAcademicClass(classId: string) {
  queuePrepareTeaching({ pathway: 'school', classId });
}

type Caller = { role: string; id: string; school_id: string | null };

async function getCaller(): Promise<Caller | null> {
  const supabase = await createServerClient();
  const { data: { user }, error: authErr } = await supabase.auth.getUser();
  if (authErr || !user) return null;
  const admin = adminClient();
  const { data: caller } = await admin
    .from('portal_users')
    .select('role, id, school_id')
    .eq('id', user.id)
    .single();
  if (!caller || !['admin', 'teacher', 'school'].includes(caller.role)) return null;
  return caller as Caller;
}

/** Returns all school IDs a teacher is assigned to (primary + teacher_schools). */
async function teacherSchoolIds(caller: Caller): Promise<string[]> {
  const ids: string[] = [];
  if (caller.school_id) ids.push(caller.school_id);
  const { data: ts } = await adminClient()
    .from('teacher_schools')
    .select('school_id')
    .eq('teacher_id', caller.id);
  (ts ?? []).forEach((r: any) => {
    if (r.school_id && !ids.includes(r.school_id)) ids.push(r.school_id);
  });
  return ids;
}

async function teacherCanOwnSchool(admin: ReturnType<typeof adminClient>, teacherId: string, schoolId: string) {
  const { data: teacher } = await admin.from('portal_users')
    .select('id, role, school_id, is_active, is_deleted').eq('id', teacherId).maybeSingle();
  if (!teacher || teacher.role !== 'teacher' || teacher.is_active === false || teacher.is_deleted === true) return false;
  if (teacher.school_id === schoolId) return true;
  const { data: assignment } = await admin.from('teacher_schools').select('id')
    .eq('teacher_id', teacherId).eq('school_id', schoolId).maybeSingle();
  return !!assignment;
}
/** Classes this person chose to keep off their own list. */
async function hiddenClassIds(admin: ReturnType<typeof adminClient>, userId: string): Promise<Set<string>> {
  const { data } = await admin.from('portal_users').select('metadata').eq('id', userId).maybeSingle();
  const ids = (data?.metadata as { hidden_classes?: unknown } | null)?.hidden_classes;
  return new Set(Array.isArray(ids) ? ids as string[] : []);
}

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/classes
// Returns classes visible to the current user with accurate student counts.
//   admin:   all classes (optionally filtered by ?school_id=)
//   teacher: classes in their assigned school(s) (optionally filtered by ?school_id= if in scope)
//   school:  only classes belonging to their own school
// ─────────────────────────────────────────────────────────────────────────────
export async function GET(request: NextRequest) {
  try {
    const caller = await getCaller();
    if (!caller) return NextResponse.json({ error: 'Staff access required' }, { status: 403 });

    const admin = adminClient();
    const { searchParams } = new URL(request.url);
    const schoolFilter = searchParams.get('school_id');
    // A class put away stays out of every list and dropdown; only screens about past work ask for it.
    const withPutAway = searchParams.get('put_away') === 'include';
    // ?mine=true: for teacher role, return only classes they personally teach
    const mineOnly = searchParams.get('mine') === 'true';

    let query = admin
      .from('classes')
      .select(`
        id, name, description, status, max_students, current_students,
        start_date, end_date, schedule, teacher_id, program_id, current_course_id, school_id, term_id, academic_offering_id, offering_period_id, created_at,
        academic_offerings ( id, title, enrollment_type, pathway, programme_id ),
        academic_offering_periods ( id, label, sequence_number, starts_on, ends_on ),
        qa_grade_key, qa_grade_band, qa_track_hint, qa_spine_lane,
        band_lvl, band_low, band_high,
        academic_terms ( id, academic_year, term_label, term_number ),
        programs ( id, name ),
        portal_users!classes_teacher_id_fkey ( id, full_name ),
        schools ( id, name )
      `)
      .order('created_at', { ascending: false });

    if (caller.role === 'admin') {
      // Admin may optionally filter by school
      if (schoolFilter) query = query.eq('school_id', schoolFilter) as any;
    } else if (caller.role === 'school') {
      // School role: strictly limited to their own school only — ignore any schoolFilter param
      if (!caller.school_id) return NextResponse.json({ data: [] });
      query = query.eq('school_id', caller.school_id) as any;
    } else if (caller.role === 'teacher') {
      // ?mine=true or isolation enabled → only classes this teacher personally teaches
      const isIsolated = await isTeacherIsolationOn(admin);

      if (isIsolated || mineOnly) {
        const scope = await getTeacherClassScope(admin, caller.id, caller.school_id);
        if (schoolFilter && !scope.assignedSchoolIds.includes(schoolFilter)) {
          return NextResponse.json({ data: [] });
        }
        if (scope.classIds.length === 0) return NextResponse.json({ data: [] });
        query = query.in('id', scope.classIds) as any;
        if (schoolFilter) query = query.eq('school_id', schoolFilter) as any;
      } else {
        const scopedIds = await teacherSchoolIds(caller);

        if (schoolFilter) {
          if (!scopedIds.includes(schoolFilter)) {
            return NextResponse.json({ data: [] });
          }
          query = query.eq('school_id', schoolFilter) as any;
        } else if (scopedIds.length > 0) {
          query = query.or(
            `teacher_id.eq.${caller.id},school_id.in.(${scopedIds.join(',')})`,
          ) as any;
        } else {
          query = query.eq('teacher_id', caller.id) as any;
        }
      }
    }

    if (!withPutAway) query = query.or('status.is.null,status.not.in.(completed,cancelled)') as any;

    const termFilter = searchParams.get('term_id');
    if (termFilter) {
      query = query.or(`term_id.eq.${termFilter},term_id.is.null`) as any;
    }

    const { data: classes, error } = await query;
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const classData = classes ?? [];
    if (classData.length === 0) return NextResponse.json({ data: [] });

    // ── Live student count ────────────────────────────────────────────────────
    const classIds = classData.map((c: any) => c.id).filter(Boolean) as string[];
    const countMap: Record<string, number> = {};
    classIds.forEach((cid) => { countMap[cid] = 0; });

    // 1. Students directly assigned via class_id FK + canonical current-session vs 3rd-term split
    const confirmedMap: Record<string, number> = {};
    const unconfirmedMap: Record<string, number> = {};
    classIds.forEach((cid) => {
      confirmedMap[cid] = 0;
      unconfirmedMap[cid] = 0;
    });

    const boundary = getSessionBoundary();
    const missingCourseClassIds = classData
      .filter((c: any) => !c.current_course_id)
      .map((c: any) => c.id as string);
    const existingCourseIds = Array.from(
      new Set(classData.map((c: any) => c.current_course_id).filter(Boolean) as string[]),
    );
    const [directStudentsRes, { data: canonicalTerm }, allRostersRes, planCoursesRes, directCoursesRes] = await Promise.all([
      fetchAllSupabaseRows<any>((from, to) =>
        admin
          .from('portal_users')
          .select('id, class_id, is_active, created_at, metadata, enrollment_type, grade')
          .eq('role', 'student')
          .eq('is_active', true)
          .eq('is_deleted', false)
          .in('class_id', classIds)
          .range(from, to),
      ),
      admin
        .from('academic_terms')
        .select('id, academic_year, term_label, term_number')
        .eq('term_label', boundary.termLabel)
        .eq('academic_year', boundary.periodLabel)
        .maybeSingle(),
      fetchAllSupabaseRows<any>((from, to) =>
        (admin as any)
          .from('class_term_rosters')
          .select('student_id, class_id, status, term_id, started_at, reinstated_at, ended_at')
          .in('class_id', classIds)
          .range(from, to),
      ),
      missingCourseClassIds.length > 0
        ? admin
            .from('lesson_plans')
            .select('class_id, course_id, courses(id, title, program_id)')
            .in('class_id', missingCourseClassIds)
            .not('course_id', 'is', null)
            .order('updated_at', { ascending: false })
        : Promise.resolve({ data: [] as any[] }),
      existingCourseIds.length > 0
        ? admin
            .from('courses')
            .select('id, title, program_id, is_active')
            .in('id', existingCourseIds)
        : Promise.resolve({ data: [] as any[] }),
    ]);

    const directCourseById = new Map<string, { id: string; title: string; program_id: string | null; is_active?: boolean | null }>();
    for (const row of (directCoursesRes?.data ?? []) as any[]) {
      if (row?.id) {
        directCourseById.set(String(row.id), {
          id: String(row.id),
          title: String(row.title || ''),
          program_id: row.program_id ? String(row.program_id) : null,
          is_active: row.is_active ?? true,
        });
      }
    }

    const planCourseByClassId = new Map<string, { course_id: string; title: string; program_id: string | null }>();
    for (const row of (planCoursesRes?.data ?? []) as any[]) {
      if (!row?.class_id || !row?.course_id || planCourseByClassId.has(row.class_id)) continue;
      const courseObj = Array.isArray(row.courses) ? row.courses[0] : row.courses;
      planCourseByClassId.set(row.class_id, {
        course_id: String(row.course_id),
        title: String(courseObj?.title || ''),
        program_id: courseObj?.program_id ? String(courseObj.program_id) : null,
      });
    }

    // Each term's own register, so an earlier term shows who was there then and not zero.
    const termPeople = new Map<string, Map<string, Set<string>>>();
    for (const r of allRostersRes.data ?? []) {
      if (!r.term_id || !r.student_id || takenOffRegister(r)) continue;
      const byTerm = termPeople.get(r.class_id) ?? new Map<string, Set<string>>();
      byTerm.set(r.term_id, (byTerm.get(r.term_id) ?? new Set<string>()).add(r.student_id));
      termPeople.set(r.class_id, byTerm);
    }
    const { data: termRows } = await admin.from('academic_terms')
      .select('id, academic_year, term_label, term_number, is_current, start_date')
      .lte('start_date', new Date().toISOString().slice(0, 10)).order('start_date', { ascending: false });
    const pastTerms = ((termRows ?? []) as any[]).filter((t) => !t.is_current && [...termPeople.values()].some((m) => m.has(t.id)))
      .map((t) => ({ id: t.id, label: `${t.term_label} ${t.academic_year}` }));

    const directStudents = directStudentsRes.data ?? [];
    const allRosters = allRostersRes.data ?? [];
    const canonicalTermId = (canonicalTerm as { id?: string } | null)?.id ?? null;
    // The one answer to who is here this year, the same as on every other page.
    const standings = await loadStandings(admin, directStudents);

    // Learners whose own grade is not one this class is for, such as last session's children who have moved up.
    // A class whose name gives no grade, like one for apps, takes everybody.
    const gradesFor = new Map((classData ?? []).map((c: any) => [c.id as string, new Set(parseGrades(c.name).length ? gradesOf(c) : [])]));
    const misplaced = new Map<string, Record<string, number>>();
    directStudents.forEach((s: any) => {
      if (!s.class_id) return;
      const status = standings.get(s.id);
      const fits = gradesFor.get(s.class_id), own = canonicalGrade(s.grade);
      if (own && fits?.size && !fits.has(own) && (status === 'confirmed_current' || status === 'carryover_unconfirmed')) misplaced.set(s.class_id, { ...misplaced.get(s.class_id), [own]: (misplaced.get(s.class_id)?.[own] ?? 0) + 1 });
      if (status === 'confirmed_current') {
        confirmedMap[s.class_id] = (confirmedMap[s.class_id] ?? 0) + 1;
        countMap[s.class_id] = (countMap[s.class_id] ?? 0) + 1;
      } else if (status === 'carryover_unconfirmed') {
        unconfirmedMap[s.class_id] = (unconfirmedMap[s.class_id] ?? 0) + 1;
        countMap[s.class_id] = (countMap[s.class_id] ?? 0) + 1;
      }
    });

    const canonicalTermObj = canonicalTerm as { id?: string; academic_year?: string; term_label?: string; term_number?: number } | null;
    const hiddenIds = await hiddenClassIds(admin, caller.id);
    const enriched = classData.map((c: any) => {
      const enrType = c.academic_offerings?.enrollment_type ?? null;
      const isTermly = !enrType || enrType === 'school' || enrType === 'online';
      const staleTerm = Boolean(
        isTermly
        && !isClosedClass(c)
        && canonicalTermObj?.id
        && (
          !c.academic_terms
          || c.academic_terms.academic_year !== boundary.periodLabel
          || c.academic_terms.term_label !== boundary.termLabel
        ),
      );
      const planCourse = planCourseByClassId.get(c.id) ?? null;
      const resolvedCourseId = c.current_course_id || planCourse?.course_id || null;
      const directCourse = resolvedCourseId ? directCourseById.get(String(resolvedCourseId)) ?? null : null;
      const resolvedCourse = directCourse
        ?? (planCourse?.course_id && planCourse?.title
          ? { id: planCourse.course_id, title: planCourse.title, program_id: planCourse.program_id, is_active: true }
          : null);
      return {
        ...c,
        hidden: hiddenIds.has(c.id),
        current_course_id: resolvedCourseId,
        current_course: resolvedCourse,
        program_id: c.program_id || resolvedCourse?.program_id || planCourse?.program_id || c.academic_offerings?.programme_id || null,
        academic_terms: staleTerm ? canonicalTermObj : c.academic_terms,
        term_id: staleTerm && canonicalTermObj?.id ? canonicalTermObj.id : c.term_id,
        current_students: confirmedMap[c.id] ?? 0,
        total_active_students: countMap[c.id] ?? 0,
        confirmed_students: confirmedMap[c.id] ?? 0,
        unconfirmed_students: unconfirmedMap[c.id] ?? 0,
        other_grades: misplaced.get(c.id) ?? null,
        term_counts: Object.fromEntries([...(termPeople.get(c.id) ?? [])].map(([term, people]) => [term, people.size])),
      };
    });

    return NextResponse.json({ data: enriched, past_terms: pastTerms });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}

// PATCH /api/classes — hide a class from my own list, or show it again. Nobody else's list changes.
export async function PATCH(request: NextRequest) {
  const caller = await getCaller();
  if (!caller) return NextResponse.json({ error: 'Staff access required' }, { status: 403 });
  if (caller.role === 'school') return NextResponse.json({ error: SCHOOL_VIEW_ONLY }, { status: 403 });
  const body = await request.json().catch(() => ({}));
  if (typeof body.class_id !== 'string' || typeof body.hidden !== 'boolean') {
    return NextResponse.json({ error: 'Choose a class to hide or show.' }, { status: 400 });
  }
  const admin = adminClient();
  const { data: me, error: readError } = await admin.from('portal_users').select('metadata').eq('id', caller.id).maybeSingle();
  if (readError || !me) return NextResponse.json({ error: 'Your list could not be read. Please try again.' }, { status: 500 });
  const metadata = me.metadata && typeof me.metadata === 'object' && !Array.isArray(me.metadata) ? me.metadata as Record<string, any> : {};
  const hidden = new Set<string>(Array.isArray(metadata.hidden_classes) ? metadata.hidden_classes : []);
  if (body.hidden) hidden.add(body.class_id); else hidden.delete(body.class_id);
  const { error } = await admin.from('portal_users').update({ metadata: { ...metadata, hidden_classes: [...hidden] } }).eq('id', caller.id);
  if (error) return NextResponse.json({ error: 'Your list could not be saved. Please try again.' }, { status: 500 });
  return NextResponse.json({ success: true });
}

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/classes — create a new class
// admin: full control; teacher: must be assigned to the chosen school
// school role: cannot create classes via API
// ─────────────────────────────────────────────────────────────────────────────
export async function POST(request: NextRequest) {
  try {
    const caller = await getCaller();
    if (!caller) return NextResponse.json({ error: 'Staff access required' }, { status: 403 });
    if (caller.role === 'school') return NextResponse.json({ error: SCHOOL_VIEW_ONLY }, { status: 403 });

    if (!['admin', 'teacher'].includes(caller.role)) {
      return NextResponse.json({ error: 'Only admins and teachers can create classes' }, { status: 403 });
    }

    const body = await request.json();
    const enrollmentType = ['school', 'online', 'in_person', 'special'].includes(String(body.enrollment_type))
      ? String(body.enrollment_type)
      : 'school';

    const preferredOfferingId = typeof body.academic_offering_id === 'string' && body.academic_offering_id
      ? body.academic_offering_id
      : null;
    // ── Field whitelist — never trust raw body ────────────────────────────────
    const insertRow: Record<string, unknown> = {};
    const allowedFields = ['name', 'description', 'program_id', 'current_course_id', 'max_students', 'status', 'schedule', 'start_date', 'end_date', 'term_id'];
    for (const f of allowedFields) {
      if (f in body && body[f] != null) insertRow[f] = body[f];
    }

    if (!insertRow.name && !insertRow.program_id) {
      return NextResponse.json({ error: 'A class name, or a programme to auto-name it, is required' }, { status: 400 });
    }

    const admin = adminClient();

    // Keep class setup and report entry aligned: a course focus may only come
    // from the programme selected for this class.
    if (insertRow.current_course_id) {
      if (!insertRow.program_id) {
        return NextResponse.json({ error: 'Select a programme before choosing a course.' }, { status: 400 });
      }
      const { data: selectedCourse } = await admin
        .from('courses')
        .select('id, program_id')
        .eq('id', insertRow.current_course_id as string)
        .maybeSingle();
      if (!selectedCourse || selectedCourse.program_id !== insertRow.program_id) {
        return NextResponse.json({ error: 'The selected course does not belong to this programme.' }, { status: 400 });
      }
    }

    if (caller.role === 'teacher') {
      // Force teacher_id to the caller — they cannot assign to another teacher
      insertRow.teacher_id = caller.id;

      // Validate school_id is one the teacher is actually assigned to
      const requestedSchoolId: string | null = typeof body.school_id === 'string' ? body.school_id : null;
      if (requestedSchoolId) {
        const scopedIds = await teacherSchoolIds(caller);
        if (!scopedIds.includes(requestedSchoolId)) {
          return NextResponse.json(
            { error: 'You are not assigned to the school you selected for this class.' },
            { status: 403 },
          );
        }
        insertRow.school_id = requestedSchoolId;
      } else if (caller.school_id) {
        // Default to teacher's primary school if none specified
        insertRow.school_id = caller.school_id;
      } else {
        return NextResponse.json(
          { error: 'A class must belong to a school. You are not assigned to any school.' },
          { status: 400 },
        );
      }
    } else {
      // Admin: school_id is required — classes cannot exist without a school
      const schoolId = typeof body.school_id === 'string' ? body.school_id : null;
      if (!schoolId) {
        return NextResponse.json(
          { error: 'school_id is required. A class must belong to a school.' },
          { status: 400 },
        );
      }
      insertRow.school_id = schoolId;
      let ownerId = typeof body.teacher_id === 'string' && body.teacher_id ? body.teacher_id : null;
      // Inline canonical creation (for example from bulk registration) may ask
      // the server to choose an existing teacher already assigned to the school.
      if (!ownerId && body.auto_assign_teacher === true) {
        ownerId = (await selectAutomaticClassTeacher(admin, schoolId))?.id ?? null;
      }
      if (!ownerId && body.auto_assign_teacher === true) {
        const { data: assignments } = await admin
          .from('teacher_schools')
          .select('teacher_id')
          .eq('school_id', schoolId);
        for (const assignment of assignments ?? []) {
          const candidateId = (assignment as { teacher_id?: string }).teacher_id;
          if (candidateId && await teacherCanOwnSchool(admin, candidateId, schoolId)) {
            ownerId = candidateId;
            break;
          }
        }
        if (!ownerId) {
          const { data: schoolTeacher } = await admin
            .from('portal_users')
            .select('id')
            .eq('role', 'teacher')
            .eq('school_id', schoolId)
            .eq('is_active', true)
            .eq('is_deleted', false)
            .limit(1)
            .maybeSingle();
          ownerId = (schoolTeacher as { id?: string } | null)?.id ?? null;
        }
      }
      if (!ownerId) {
        return NextResponse.json({ error: 'No assigned teacher is available to own this class.' }, { status: 400 });
      }
      if (!await teacherCanOwnSchool(admin, ownerId, schoolId)) {
        if (caller.role === 'admin') {
          const { error: assocErr } = await admin
            .from('teacher_schools')
            .insert({
              teacher_id: ownerId,
              school_id: schoolId,
              assigned_by: caller.id,
              assigned_at: new Date().toISOString(),
              is_primary: false,
            });
          if (assocErr) {
            return NextResponse.json({ error: `Failed to automatically assign the teacher to this school: ${assocErr.message}` }, { status: 500 });
          }
        } else {
          return NextResponse.json({ error: 'The selected class owner is not an active teacher assigned to this school.' }, { status: 400 });
        }
      }
      insertRow.teacher_id = ownerId;
    }

    insertRow.created_at = new Date().toISOString();
    // current_students starts at 0 — set by enroll routes, never by client
    insertRow.current_students = 0;

    // Canonical placement fields — one consistent convention for EVERY class, whether
    // auto-named or teacher-named. Derive the tier (from the programme, never age) and a
    // numeric band (from the grade/range at the chosen granularity) so a manually-created
    // class participates in placement exactly like an auto-created one.
    {
      const rangeSource = String(body.grade ?? body.section ?? body.range ?? insertRow.qa_grade_band ?? '');
      let progName: string | null = null;
      if (insertRow.program_id) {
        const { data: prog } = await admin.from('programs').select('name').eq('id', insertRow.program_id as string).maybeSingle();
        progName = (prog as { name?: string } | null)?.name ?? null;
      }
      // Teacher-chosen granularity: 'single' (one grade) or 'fixed' (banded, default).
      const granularity = body.band_granularity === 'single' ? 'single' : 'fixed';
      const band = bandForGrade(rangeSource, granularity) || parseBandLabel(rangeSource);
      const tier = canonicalTier(progName);
      if (tier) insertRow.tier = tier;
      if (band) {
        insertRow.band_lvl = band.lvl;
        insertRow.band_low = band.low;
        insertRow.band_high = band.high;
        insertRow.qa_grade_band = band.label;
      } else if (rangeSource) {
        const legacy = gradeBand(rangeSource) || formatGradeRange(parseGrades(rangeSource));
        if (legacy) insertRow.qa_grade_band = legacy;
      }

      // Compose "School · Programme · Band" whenever a programme is chosen — ENFORCED: a
      // free-typed name is ignored so every programme class follows one convention. Works
      // without a school too (independent/online → "Programme · Band").
      if (progName && (!insertRow.name || body.auto_name || insertRow.program_id)) {
        let schoolName = '';
        if (insertRow.school_id) {
          const { data: sch } = await admin.from('schools').select('name').eq('id', insertRow.school_id as string).maybeSingle();
          schoolName = (sch as { name?: string } | null)?.name ?? '';
        }
        const built = buildClassName({ schoolName, programme: progName, range: band?.label || (insertRow.qa_grade_band as string) || null, online: /online/i.test(schoolName) });
        if (built) insertRow.name = built;
      }
    }
    if (!insertRow.name && insertRow.program_id) {
      return NextResponse.json({ error: 'Could not resolve the programme to compose a class name.' }, { status: 400 });
    }
    if (!insertRow.name) {
      return NextResponse.json({ error: 'Class name is required' }, { status: 400 });
    }
    insertRow.name = cleanClassName(String(insertRow.name));
    if (!insertRow.name) {
      return NextResponse.json({ error: 'Class name is required' }, { status: 400 });
    }

    // No course chosen? Work it out from the school's adopted editions, the band, and what the
    // rest of the school already teaches — the same answer the picker proposes. Classes created
    // through bulk registration and other server paths land ready instead of waiting for the
    // nightly readiness sweep. Ambiguity is left alone: a person still decides between two live
    // editions, and a course with no curriculum is never chosen automatically.
    if (!insertRow.current_course_id && insertRow.program_id) {
      try {
        const suggestion = await loadCourseRecommendation(admin, {
          programId: String(insertRow.program_id),
          schoolId: insertRow.school_id ? String(insertRow.school_id) : null,
          grade: String(body.grade ?? body.section ?? body.range ?? insertRow.qa_grade_band ?? ''),
          classLabel: String(insertRow.name),
        });
        if (suggestion.recommended?.teachable && suggestion.confidence !== 'ambiguous') {
          insertRow.current_course_id = suggestion.recommended.id;
        }
      } catch {
        // Inference is a convenience — never block class creation on it.
      }
    }

    // Resolve a live session when none was supplied so create/reuse stay year+term scoped.
    if (!insertRow.term_id) {
      try {
        const { liveAcademicSession } = await import('@/lib/reports/academic-period');
        const live = liveAcademicSession();
        const { data: liveTerm } = await admin
          .from('academic_terms')
          .select('id, start_date, end_date')
          .eq('academic_year', live.periodLabel)
          .eq('term_label', live.termLabel)
          .maybeSingle();
        if ((liveTerm as any)?.id) {
          insertRow.term_id = (liveTerm as any).id;
          if (!insertRow.start_date && (liveTerm as any).start_date) insertRow.start_date = (liveTerm as any).start_date;
          if (!insertRow.end_date && (liveTerm as any).end_date) insertRow.end_date = (liveTerm as any).end_date;
        }
      } catch { /* academic_terms optional */ }
    }

    let existingQuery = admin
      .from('classes')
      .select()
      .eq('school_id', insertRow.school_id as string)
      .order('created_at', { ascending: true });
    // Never reuse a same-named class across different academic sessions.
    if (insertRow.term_id) {
      existingQuery = existingQuery.eq('term_id', insertRow.term_id as string);
    } else {
      existingQuery = existingQuery.is('term_id', null);
    }
    // Compare the way people read names: an extra space once made a second copy of a class.
    const { data: sameTermClasses } = await existingQuery;
    const existingClass = (sameTermClasses ?? []).find((row: any) => !isClosedClass(row) && isSameClassName(row.name, String(insertRow.name))) ?? null;
    if (existingClass) {
      if ((existingClass as any).teacher_id && (existingClass as any).teacher_id !== insertRow.teacher_id) {
        const { data: owner } = await admin
          .from('portal_users')
          .select('full_name')
          .eq('id', (existingClass as any).teacher_id)
          .maybeSingle();
        const ownerName = (owner as { full_name?: string } | null)?.full_name || 'another teacher';
        return NextResponse.json(
          { error: `A class named "${(existingClass as any).name}" already exists for this term and is owned by ${ownerName}.` },
          { status: 400 }
        );
      }
      const reuseUpdate: Record<string, unknown> = {};
      if (!(existingClass as any).teacher_id && insertRow.teacher_id) {
        reuseUpdate.teacher_id = insertRow.teacher_id;
      }
      if (insertRow.current_course_id && (existingClass as any).current_course_id !== insertRow.current_course_id) {
        reuseUpdate.current_course_id = insertRow.current_course_id;
      }
      if (Object.keys(reuseUpdate).length > 0) {
        reuseUpdate.updated_at = new Date().toISOString();
        await admin
          .from('classes')
          .update(reuseUpdate)
          .eq('id', (existingClass as any).id);
        Object.assign(existingClass as any, reuseUpdate);
      }
      const { error: pathwayError } = await (admin as any).rpc('ensure_class_academic_pathway', {
        p_class_id: (existingClass as any).id,
        p_enrollment_type: enrollmentType,
        p_preferred_offering_id: preferredOfferingId,
        p_actor_id: caller.id,
      });
      if (pathwayError) return NextResponse.json({ error: pathwayError.message }, { status: 409 });
      const { data: fusedClass } = await admin.from('classes').select().eq('id', (existingClass as any).id).single();
      prepareAcademicClass((existingClass as any).id);
      return NextResponse.json({ data: fusedClass ?? existingClass, reused: true }, { status: 200 });
    }

    const { data, error } = await admin
      .from('classes')
      .insert(insertRow)
      .select()
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const { error: pathwayError } = await (admin as any).rpc('ensure_class_academic_pathway', {
      p_class_id: (data as any).id,
      p_enrollment_type: enrollmentType,
      p_preferred_offering_id: preferredOfferingId,
      p_actor_id: caller.id,
    });
    if (pathwayError) {
      await admin.from('classes').delete().eq('id', (data as any).id);
      return NextResponse.json({ error: pathwayError.message }, { status: 409 });
    }
    const { data: fusedClass } = await admin.from('classes').select().eq('id', (data as any).id).single();
    prepareAcademicClass((data as any).id);

    await logAudit(admin as any, {
      action: 'create_class',
      actorId: caller.id,
      resourceType: 'class',
      resourceId: (data as any)?.id ?? null,
      newValue: (data as any)?.name ?? null,
    });
    return NextResponse.json({ data: fusedClass ?? data }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}
