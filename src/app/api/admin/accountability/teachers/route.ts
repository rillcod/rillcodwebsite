import { NextResponse } from 'next/server';
import { joinedAfter, reportMatchesCurrentTerm } from '@/lib/accountability/load-people';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import type { Database } from '@/types/supabase';
import { roleHasCapability } from '@/lib/auth/capabilities';
import { auditContent, contentVerdict, type ContentAuditInput } from '@/lib/academic/content-inventory';
import { loadStandings } from '@/lib/academic/standing';
import { schemeOverview } from '@/lib/server/scheme-overview';
import { isOpenClass } from '@/lib/accountability/figures';
import { loadLastSeen } from '@/lib/accountability/week';
import { belongsToTerm } from '@/lib/accountability/term-work';
import type { WeekPackageAsset } from '@/lib/academic/week-package';
import { allRows, fetchAllSupabaseRows } from '@/lib/supabase/fetch-all-rows';

export const dynamic = 'force-dynamic';

const NO_STORE = { headers: { 'Cache-Control': 'no-store' } };

function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Server misconfiguration: SUPABASE keys not set');
  return createClient<Database>(url, key);
}

async function assertAdmin() {
  const supabase = await createServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { data: caller } = await supabase.from('portal_users').select('role').eq('id', user.id).maybeSingle();
  if (!roleHasCapability(caller?.role, 'view_accountability')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  return null;
}

/** What a teacher has prepared to teach, and how much of it students can see. */
export type ContentAccountability = {
  /** How many of the five week-package assets exist at all (0-5). */
  prepared: number;
  /** How many of the five have at least one item visible to students (0-5). */
  released: number;
  prepared_pct: number;
  released_pct: number;
  missing: WeekPackageAsset[];
  held_back: WeekPackageAsset[];
  weeks_touched: number;
  /** Work exists but not one item of it reaches a student. */
  prepared_but_invisible: boolean;
  verdict: string;
};

export type TeacherClassDetail = {
  class_id: string;
  class_name: string;
  school_id: string | null;
  school_name: string | null;
  content: ContentAccountability;
  /** The class against its scheme of work, as the Scheme of Work page counts it. Null when it could not be read. */
  scheme: { taught: number; total: number; /** Weeks gone by that nobody ticked. */ open: number; words: string; no_topics: boolean } | null;
  true_students: number;
  /** Learners the roster marks as gone this term — shown, never quietly dropped. */
  withdrawn: number;
  /** Last session's learners nobody has checked yet. They are never counted as missing a result. */
  to_check: number;
  reports_total: number;
  published: number;
  drafts: number;
  missing: number;
  completion_pct: number;
  published_pct: number;
  status: 'complete' | 'drafts' | 'incomplete' | 'empty';
  students: Array<{
    id: string;
    full_name: string | null;
    email: string | null;
    report_status: 'published' | 'draft' | 'missing' | 'not_due';
    overall_grade: string | null;
    published_at: string | null;
  }>;
};

export type TeacherWorkloadCard = {
  teacher_id: string;
  full_name: string | null;
  email: string | null;
  is_active: boolean;
  school_name: string | null;
  class_count: number;
  true_students: number;
  /** Learners who left this term, counted so a teacher cannot improve by attrition. */
  withdrawn: number;
  to_check: number;
  reports_total: number;
  published: number;
  drafts: number;
  missing: number;
  completion_pct: number;
  published_pct: number;
  all_classes_complete: boolean;
  all_published: boolean;
  has_true_students: boolean;
  /** Weeks of the scheme ticked as taught, in classes that have learners. Null when it could not be read. */
  weeks_taught: number | null;
  weeks_total: number;
  weeks_open: number;
  classes_without_topics: number;
  /** Classes with no teaching content prepared at all. */
  classes_without_content: number;
  /** Classes holding prepared content that no student can see. */
  classes_withholding_content: number;
  /** Mean of the five-asset preparation score across the teacher's classes. */
  content_prepared_pct: number;
  content_released_pct: number;
  /** Live teacher activity telemetry for executive monitoring. */
  last_active_at: string | null;
  days_since_active: number | null;
  attendance_days_14d: number;
  cbt_exams_count: number;
  study_materials_count: number;
  performance_score: number;
  status: 'complete' | 'drafts' | 'incomplete' | 'no_students' | 'no_classes';
  courses: string[];
  classes: TeacherClassDetail[];
};

/**
 * GET /api/admin/accountability/teachers
 * Per-teacher workload: classes owned, true roster students, report completeness & publish state.
 */
export async function GET() {
  const authErr = await assertAdmin();
  if (authErr) return authErr;

  let db: ReturnType<typeof adminClient>;
  try {
    db = adminClient();
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Server error' }, { status: 500 });
  }

  const { data: term, error: termError } = await db
    .from('academic_terms')
    .select('id, academic_year, term_label, start_date, end_date, is_current')
    .eq('is_current', true)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (termError) return NextResponse.json({ error: `Load current academic term: ${termError.message}` }, { status: 500 });

  const { data: teachers, error: teacherErr } = await fetchAllSupabaseRows((from, to) => db
    .from('portal_users')
    .select('id, full_name, email, is_active, school_name, school_id, last_login')
    .eq('role', 'teacher')
    .eq('is_deleted', false)
    .order('full_name')
    .range(from, to));

  if (teacherErr) {
    return NextResponse.json({ error: teacherErr.message }, { status: 500 });
  }
  const seen = await loadLastSeen(db, (teachers ?? []) as any[]);

  const teacherList = teachers ?? [];
  if (teacherList.length === 0) {
    return NextResponse.json({
      term_context: term,
      teachers: [] as TeacherWorkloadCard[],
      summary: { teachers: 0, complete: 0, drafts: 0, incomplete: 0, no_students: 0, no_classes: 0 },
    }, NO_STORE);
  }

  const teacherIds = teacherList.map((t) => t.id);
  /** A report belongs here only when it is this term's of this session, by the one rule the whole page uses. */
  const ofThisTerm = (r: unknown) => reportMatchesCurrentTerm(r as never, term as never, new Map(term ? [[term.id, term as never]] : []));
  // The same count the Scheme of Work page shows. A failed read is said, and never shown as "taught nothing".
  const schemeRead = schemeOverview(db, null, { nextTerm: false }).catch((cause) => { console.error('[accountability] scheme', cause); return null; });

  const { data: classes, error: classError } = await fetchAllSupabaseRows((from, to) => db
    .from('classes')
    .select('id, name, teacher_id, school_id, status, schools(name, created_at)')
    .in('teacher_id', teacherIds)
    .order('id')
    .range(from, to));
  if (classError) return NextResponse.json({ error: `Load teacher classes: ${classError.message}` }, { status: 500 });

  // Classes that ended or were put away are finished work, not work a teacher still owes.
  const classList = (classes ?? []).filter(isOpenClass);
  const classIds = classList.map((c) => c.id);

  // Week-package content for those classes. Reports alone said nothing about
  // whether a teacher had actually prepared anything to teach, or whether what
  // they prepared ever reached a student — the platform held 10 lessons, all
  // draft, and 8 flashcard decks, all withheld, while looking "ready".
  type ContentBucket = { [K in keyof ContentAuditInput]-?: NonNullable<ContentAuditInput[K]>[number][] };
  const contentByClass = new Map<string, ContentBucket>();
  const bucket = (classId: string | null | undefined): ContentBucket | null => {
    if (!classId) return null;
    let entry = contentByClass.get(classId);
    if (!entry) {
      entry = { lessons: [], slides: [], flashcards: [], assignments: [] };
      contentByClass.set(classId, entry);
    }
    return entry;
  };

  const attendanceDatesByTeacher = new Map<string, Set<string>>();
  const cbtExamsByClass = new Map<string, number>();
  const materialsByClass = new Map<string, number>();

  const fourteenDaysAgoIso = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  if (teacherIds.length > 0) {
    for (let i = 0; i < teacherIds.length; i += 100) {
      const tChunk = teacherIds.slice(i, i + 100);
      const { data: attRows, error: attError } = await allRows(db
        .from('attendance')
        .select('recorded_by, created_at')
        .in('recorded_by', tChunk)
        .gte('created_at', fourteenDaysAgoIso));
      // A failed read would accuse every teacher of marking no register.
      if (attError) return NextResponse.json({ error: `Load registers marked: ${attError.message}` }, { status: 500 });
      for (const row of attRows ?? []) {
        if (!row.recorded_by || !row.created_at) continue;
        let set = attendanceDatesByTeacher.get(row.recorded_by);
        if (!set) {
          set = new Set<string>();
          attendanceDatesByTeacher.set(row.recorded_by, set);
        }
        set.add(row.created_at.slice(0, 10));
      }
    }
  }

  if (classIds.length > 0) {
    for (let i = 0; i < classIds.length; i += 100) {
      const chunk = classIds.slice(i, i + 100);
      const [lessons, slides, flashcards, assignments, examsRes, plans] = await Promise.all([
        fetchAllSupabaseRows((from, to) => db.from('lessons').select('class_id, lesson_plan_id, status, curriculum_week_number, metadata').in('class_id', chunk).range(from, to)),
        fetchAllSupabaseRows((from, to) => db.from('lesson_materials').select('class_id, lesson_plan_id, curriculum_week_number').in('class_id', chunk).range(from, to)),
        fetchAllSupabaseRows((from, to) => db.from('flashcard_decks').select('class_id, lesson_plan_id, term_id, is_public, curriculum_week_number').in('class_id', chunk).range(from, to)),
        fetchAllSupabaseRows((from, to) => db.from('assignments').select('class_id, lesson_plan_id, term_id, assignment_type, is_active, curriculum_week_number, metadata').in('class_id', chunk).range(from, to)),
        fetchAllSupabaseRows((from, to) => db.from('cbt_exams').select('id, class_id, lesson_plan_id, term_id, is_active').in('class_id', chunk).eq('is_active', true).order('id').range(from, to)),
        fetchAllSupabaseRows((from, to) => db.from('lesson_plans').select('id, term_id').in('class_id', chunk).order('id').range(from, to)),
      ]);
      const contentError = lessons.error || slides.error || flashcards.error || assignments.error || examsRes.error || plans.error;
      if (contentError) return NextResponse.json({ error: `Load teacher content evidence: ${contentError.message}` }, { status: 500 });
      // Last term's lessons and exams stay with last term.
      const planTerm = new Map((plans.data ?? []).map((p) => [p.id, p.term_id]));
      const now = <T extends { lesson_plan_id?: string | null }>(rows: T[] | null) => (rows ?? []).filter((row) => belongsToTerm(row, planTerm, term?.id ?? null));
      for (const row of now(lessons.data)) bucket(row.class_id)?.lessons.push(row as never);
      for (const row of now(slides.data)) {
        bucket(row.class_id)?.slides.push(row as never);
        if (row.class_id) materialsByClass.set(row.class_id, (materialsByClass.get(row.class_id) ?? 0) + 1);
      }
      for (const row of now(flashcards.data)) bucket(row.class_id)?.flashcards.push(row as never);
      for (const row of now(assignments.data)) bucket(row.class_id)?.assignments.push(row as never);
      for (const row of now(examsRes.data)) {
        if (!row.class_id) continue;
        cbtExamsByClass.set(row.class_id, (cbtExamsByClass.get(row.class_id) ?? 0) + 1);
      }
    }
  }

  // Who is actually in each class.
  //
  // This read class_term_rosters alone, which covers 262 of 895 active learners
  // — 633 have no roster row at all. Every figure the workspace showed was
  // therefore drawn from under a third of the school, while presenting itself
  // as the whole picture: a teacher with forty learners and no roster rows read
  // as having none, and their completion percentage was computed against zero.
  //
  // portal_users.class_id is the complete record — every active student has one.
  // The roster is kept as an overlay for the one thing it does better: marking
  // someone withdrawn or removed for a term, which class_id cannot express.
  let rosterRows: Array<{ class_id: string; student_id: string; status: string | null }> = [];
  const withdrawnByClass = new Map<string, number>();
  const toCheckByClass = new Map<string, number>();
  const studentMap = new Map<string, { id: string; full_name: string | null; email: string | null; is_active: boolean; enrollment_type: string | null }>();
  if (classIds.length > 0) {
    const membership = new Map<string, { class_id: string; is_active: boolean; created_at: string | null; metadata: any; enrollment_type: string | null }>();
    for (let i = 0; i < classIds.length; i += 100) {
      const chunk = classIds.slice(i, i + 100);
      const { data, error } = await fetchAllSupabaseRows((from, to) => db
        .from('portal_users')
        .select('id, full_name, email, class_id, is_active, enrollment_type, created_at, metadata')
        .eq('role', 'student')
        .eq('is_deleted', false)
        .in('class_id', chunk)
        .range(from, to));
      if (error) return NextResponse.json({ error: `Load class membership: ${error.message}` }, { status: 500 });
      for (const row of (data ?? []) as any[]) {
        if (row.class_id) {
          membership.set(row.id, {
            class_id: row.class_id,
            is_active: !!row.is_active,
            created_at: row.created_at ?? null,
            metadata: row.metadata ?? null,
            enrollment_type: row.enrollment_type ?? null,
          });
          studentMap.set(row.id, {
            id: row.id,
            full_name: row.full_name ?? null,
            email: row.email ?? null,
            is_active: !!row.is_active,
            enrollment_type: row.enrollment_type ?? null,
          });
        }
      }
    }

    const standings = await loadStandings(db, [...membership].map(([id, member]) => ({ id, ...member })));
    for (const [studentId, member] of membership.entries()) {
      withdrawnByClass.set(member.class_id, (withdrawnByClass.get(member.class_id) ?? 0) + (standings.get(studentId) === 'withdrawn' ? 1 : 0));
      toCheckByClass.set(member.class_id, (toCheckByClass.get(member.class_id) ?? 0) + (standings.get(studentId) === 'carryover_unconfirmed' ? 1 : 0));
    }

    rosterRows = [...membership.entries()]
      .filter(([studentId]) => standings.get(studentId) === 'confirmed_current')
      .map(([studentId, member]) => ({ class_id: member.class_id, student_id: studentId, status: 'active' }));
  }

  const studentIds = [...new Set(rosterRows.map((r) => r.student_id))];

  // Current-term reports for roster students (any teacher_id — we attribute by class ownership + report teacher)
  type ReportRow = {
    id: string;
    student_id: string;
    teacher_id: string | null;
    class_id: string | null;
    course_name: string | null;
    is_published: boolean | null;
    overall_grade: string | null;
    published_at: string | null;
  };
  const reports: ReportRow[] = [];
  if (studentIds.length > 0) {
    for (let i = 0; i < studentIds.length; i += 200) {
      const chunk = studentIds.slice(i, i + 200);
      const { data, error } = await fetchAllSupabaseRows((from, to) => {
        let rq = db
          .from('student_progress_reports')
          .select('id, student_id, teacher_id, class_id, course_name, is_published, overall_grade, published_at, term_id, report_term, report_period, report_date, created_at')
          .in('student_id', chunk)
          .range(from, to);
        if (term?.id) rq = rq.or(`term_id.eq.${term.id},term_id.is.null`);
        return rq;
      });
      if (error) return NextResponse.json({ error: `Load student progress reports: ${error.message}` }, { status: 500 });
      for (const r of data ?? []) if (ofThisTerm(r)) reports.push(r as ReportRow);
    }
  }

  // Also pull reports authored by these teachers (covers students not on their roster but they still wrote)
  for (let i = 0; i < teacherIds.length; i += 50) {
    const chunk = teacherIds.slice(i, i + 50);
    const { data, error } = await fetchAllSupabaseRows((from, to) => {
      let rq = db
        .from('student_progress_reports')
        .select('id, student_id, teacher_id, class_id, course_name, is_published, overall_grade, published_at, term_id, report_term, report_period, report_date, created_at')
        .in('teacher_id', chunk)
        .range(from, to);
      if (term?.id) rq = rq.or(`term_id.eq.${term.id},term_id.is.null`);
      return rq;
    });
    if (error) return NextResponse.json({ error: `Load teacher-authored reports: ${error.message}` }, { status: 500 });
    const seen = new Set(reports.map((r) => r.id));
    for (const r of data ?? []) {
      if (!seen.has(r.id) && ofThisTerm(r)) reports.push(r as ReportRow);
    }
  }

  const schoolNameById = new Map<string, string>();
  /** Schools that joined after this term ended. No result is due from them. */
  const newSchools = new Set<string>();
  for (const c of classList) {
    const school = Array.isArray(c.schools) ? c.schools[0] : c.schools;
    if (c.school_id && school && typeof school === 'object' && 'name' in school && school.name) {
      schoolNameById.set(c.school_id, String(school.name));
      if (joinedAfter((school as { created_at?: string }).created_at, (term as { end_date?: string } | null)?.end_date)) newSchools.add(c.school_id);
    }
  }

  const isTrueStudent = (id: string) => {
    const s = studentMap.get(id);
    // Standing was already read from the register above. A second rule here would disagree with it.
    return Boolean(s);
  };

  const pickBestReport = (rows: ReportRow[]) => {
    if (rows.length === 0) return null;
    const published = rows.filter((r) => r.is_published);
    if (published.length) {
      return published.sort((a, b) => String(b.published_at || '').localeCompare(String(a.published_at || '')))[0];
    }
    return rows[0];
  };

  const overview = await schemeRead;
  const schemeOf = (classId: string): TeacherClassDetail['scheme'] => {
    if (!overview) return null;
    const rows = overview.rows.filter((row) => row.classId === classId), planned = rows.filter((row) => row.progress);
    const sum = (pick: (row: (typeof rows)[number]) => number) => planned.reduce((all, row) => all + pick(row), 0);
    return { taught: sum((row) => row.progress!.taught), total: sum((row) => row.progress!.total), open: sum((row) => row.progress!.confirm.length), words: rows[0]?.coverage.words ?? '', no_topics: rows.length > 0 && !planned.length };
  };

  const cards: TeacherWorkloadCard[] = teacherList.map((teacher) => {
    const ownedClasses = classList.filter((c) => c.teacher_id === teacher.id);
    const classDetails: TeacherClassDetail[] = ownedClasses.map((klass) => {
      const school = Array.isArray(klass.schools) ? klass.schools[0] : klass.schools;
      const schoolName = (school && typeof school === 'object' && 'name' in school)
        ? String(school.name)
        : schoolNameById.get(klass.school_id) || null;

      const rosterStudentIds = rosterRows
        .filter((r) => r.class_id === klass.id)
        .map((r) => r.student_id)
        .filter(isTrueStudent);

      const uniqueStudents = [...new Set(rosterStudentIds)];
      const students = uniqueStudents.map((sid) => {
        const profile = studentMap.get(sid)!;
        // Any result this term counts, whoever wrote it and whichever class it was written in,
        // so a learner stands the same here as everywhere else on the page.
        const best = pickBestReport(reports.filter((r) => r.student_id === sid));
        let report_status: 'published' | 'draft' | 'missing' | 'not_due' = newSchools.has(klass.school_id ?? '') ? 'not_due' : 'missing';
        if (best?.is_published) report_status = 'published';
        else if (best) report_status = 'draft';
        return {
          id: sid,
          full_name: profile.full_name,
          email: profile.email,
          report_status,
          overall_grade: best?.overall_grade ?? null,
          published_at: best?.published_at ?? null,
        };
      });

      const published = students.filter((s) => s.report_status === 'published').length;
      const drafts = students.filter((s) => s.report_status === 'draft').length;
      const missing = students.filter((s) => s.report_status === 'missing').length;
      const true_students = students.length;
      const reports_total = published + drafts;
      const completion_pct = true_students > 0
        ? Math.round(((published + drafts) / true_students) * 100)
        : 0;
      const published_pct = true_students > 0
        ? Math.round((published / true_students) * 100)
        : 0;

      let status: TeacherClassDetail['status'] = 'empty';
      if (true_students === 0 || students.every((s) => s.report_status === 'not_due')) status = 'empty';
      else if (missing === 0 && drafts === 0) status = 'complete';
      else if (missing === 0 && drafts > 0) status = 'drafts';
      else status = 'incomplete';

      const audit = auditContent(contentByClass.get(klass.id) ?? {});

      return {
        class_id: klass.id,
        class_name: klass.name,
        school_id: klass.school_id ?? null,
        school_name: schoolName,
        content: {
          prepared: audit.preparedCount,
          released: audit.releasedCount,
          prepared_pct: audit.preparedPct,
          released_pct: audit.releasedPct,
          missing: audit.missing,
          held_back: audit.heldBack,
          weeks_touched: audit.weeksTouched,
          prepared_but_invisible: audit.preparedButInvisible,
          verdict: contentVerdict(audit),
        },
        scheme: schemeOf(klass.id),
        withdrawn: withdrawnByClass.get(klass.id) ?? 0,
        to_check: toCheckByClass.get(klass.id) ?? 0,
        true_students,
        reports_total,
        published,
        drafts,
        missing,
        completion_pct,
        published_pct,
        status,
        students: students.sort((a, b) => (a.full_name || '').localeCompare(b.full_name || '')),
      };
    }).sort((a, b) => a.class_name.localeCompare(b.class_name));

    const true_students = classDetails.reduce((s, c) => s + c.true_students, 0);
    const withdrawn = classDetails.reduce((s, c) => s + c.withdrawn, 0);
    const to_check = classDetails.reduce((s, c) => s + c.to_check, 0);
    const published = classDetails.reduce((s, c) => s + c.published, 0);
    const drafts = classDetails.reduce((s, c) => s + c.drafts, 0);
    const missing = classDetails.reduce((s, c) => s + c.missing, 0);
    const reports_total = published + drafts;
    const completion_pct = true_students > 0 ? Math.round(((published + drafts) / true_students) * 100) : 0;
    const published_pct = true_students > 0 ? Math.round((published / true_students) * 100) : 0;
    const all_classes_complete = classDetails.length > 0
      && classDetails.every((c) => c.status === 'complete' || c.status === 'empty')
      && classDetails.some((c) => c.status === 'complete');
    const all_published = published > 0 && missing === 0 && drafts === 0;
    const has_true_students = true_students > 0;

    const courses = [...new Set(
      reports
        .filter((r) => r.teacher_id === teacher.id && r.course_name)
        .map((r) => String(r.course_name)),
    )].sort();

    let status: TeacherWorkloadCard['status'] = 'no_classes';
    if (classDetails.length === 0) status = 'no_classes';
    else if (!has_true_students) status = 'no_students';
    else if (all_published) status = 'complete';
    else if (missing === 0 && drafts > 0) status = 'drafts';
    else status = 'incomplete';

    const content_prepared_pct = classDetails.length
      ? Math.round(classDetails.reduce((s, c) => s + c.content.prepared_pct, 0) / classDetails.length)
      : 0;
    const content_released_pct = classDetails.length
      ? Math.round(classDetails.reduce((s, c) => s + c.content.released_pct, 0) / classDetails.length)
      : 0;

    // An empty class owes no lessons.
    const taughtTo = classDetails.filter((c) => c.true_students > 0);
    const attendance_days_14d = attendanceDatesByTeacher.get(teacher.id)?.size ?? 0;
    let cbt_exams_count = 0;
    let study_materials_count = 0;
    for (const k of classDetails) {
      cbt_exams_count += cbtExamsByClass.get(k.class_id) ?? 0;
      study_materials_count += materialsByClass.get(k.class_id) ?? 0;
    }
    // Only their own sign-in. An office edit to the account is not the teacher being active.
    const last_active_at = seen.get(teacher.id) ?? null;
    const days_since_active = last_active_at
      ? Math.max(0, Math.floor((Date.now() - new Date(last_active_at).getTime()) / (24 * 60 * 60 * 1000)))
      : null;

    // Activity score (0-100): attendance in last 14d (50%) + exams/materials activity (50%)
    const attendanceScore = Math.min(100, attendance_days_14d * 25);
    const engagementScore = Math.min(100, cbt_exams_count * 35 + study_materials_count * 15);
    const activityScore = Math.round(attendanceScore * 0.5 + engagementScore * 0.5);
    const performance_score = classDetails.length === 0
      ? 0
      : Math.min(100, Math.round(published_pct * 0.4 + content_released_pct * 0.3 + activityScore * 0.3));

    return {
      teacher_id: teacher.id,
      full_name: teacher.full_name,
      email: teacher.email,
      is_active: !!teacher.is_active,
      school_name: teacher.school_name || (teacher.school_id ? schoolNameById.get(teacher.school_id) || null : null),
      class_count: classDetails.length,
      true_students,
      withdrawn,
      to_check,
      reports_total,
      published,
      drafts,
      missing,
      completion_pct,
      published_pct,
      all_classes_complete: all_classes_complete && all_published,
      all_published,
      has_true_students,
      weeks_taught: overview ? taughtTo.reduce((n, c) => n + (c.scheme?.taught ?? 0), 0) : null,
      weeks_total: taughtTo.reduce((n, c) => n + (c.scheme?.total ?? 0), 0),
      weeks_open: taughtTo.reduce((n, c) => n + (c.scheme?.open ?? 0), 0),
      classes_without_topics: taughtTo.filter((c) => c.scheme?.no_topics).length,
      classes_without_content: classDetails.filter((c) => c.content.prepared === 0).length,
      classes_withholding_content: classDetails.filter((c) => c.content.prepared_but_invisible).length,
      content_prepared_pct,
      content_released_pct,
      last_active_at,
      days_since_active,
      attendance_days_14d,
      cbt_exams_count,
      study_materials_count,
      performance_score,
      status,
      courses,
      classes: classDetails,
    };
  });

  // Teachers with work first, then alphabetical
  const statusRank: Record<TeacherWorkloadCard['status'], number> = {
    incomplete: 0,
    drafts: 1,
    no_students: 2,
    no_classes: 3,
    complete: 4,
  };
  cards.sort((a, b) => {
    const sr = statusRank[a.status] - statusRank[b.status];
    if (sr !== 0) return sr;
    return (a.full_name || '').localeCompare(b.full_name || '');
  });

  const allClassDetails = cards.flatMap((c) => c.classes);
  const summary = {
    teachers: cards.length,
    complete: cards.filter((c) => c.status === 'complete').length,
    drafts: cards.filter((c) => c.status === 'drafts').length,
    incomplete: cards.filter((c) => c.status === 'incomplete').length,
    no_students: cards.filter((c) => c.status === 'no_students').length,
    no_classes: cards.filter((c) => c.status === 'no_classes').length,
    // Content accountability, so a teacher who files reports but prepares
    // nothing — or prepares everything and releases none of it — is visible
    // without opening each card.
    classes_total: allClassDetails.length,
    withdrawn_total: allClassDetails.reduce((s, c) => s + c.withdrawn, 0),
    classes_without_content: allClassDetails.filter((c) => c.content.prepared === 0).length,
    classes_withholding_content: allClassDetails.filter((c) => c.content.prepared_but_invisible).length,
    classes_fully_released: allClassDetails.filter((c) => c.content.released === 5).length,
    teachers_without_any_content: cards.filter(
      (c) => c.classes.length > 0 && c.classes.every((k) => k.content.prepared === 0),
    ).length,
  };

  return NextResponse.json({
    term_context: term,
    teachers: cards,
    summary,
    generated_at: new Date().toISOString(),
  }, NO_STORE);
}
