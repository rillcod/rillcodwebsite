import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllSupabaseRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { coverageSessionOrFilter, normalizePeriodLabel, normalizeTermLabel } from '@/lib/reports/academic-period';
import { isTeacherIsolationOn } from '@/lib/server/teacher-scope';
import { getTeacherClassScope } from '@/lib/server/teacher-class-scope';
import {
  buildTermStudents,
  canSeeTermStudent,
  type TermClassRow,
  type TermLearner,
  type TermReport,
  type TermRosterRow,
  type TermStudent,
  type TermViewer,
} from '@/lib/reports/term-students';

const REPORT_COLUMNS =
  'id, student_id, student_name, teacher_id, course_id, course_name, class_id, section_class, student_grade, school_id, school_name, school_section, term_id, report_term, report_period, report_date, instructor_name, overall_score, overall_grade, engagement_metrics, is_published, updated_at';

async function all<T>(query: any, what: string): Promise<T[]> {
  const { data, error } = await fetchAllSupabaseRows<T>((from, to) => query.range(from, to));
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}

/**
 * One school's learners in a term that is over, in the class they had THEN.
 * Null for the running term, a term not on record, or one with nobody listed:
 * the caller then uses today's list. The caller must already have checked access.
 */
export async function loadFinishedTermStudents(
  admin: SupabaseClient<any>,
  schoolId: string,
  termId: string | null | undefined,
  today = new Date().toISOString().slice(0, 10),
): Promise<TermStudent[] | null> {
  if (!termId) return null;
  const { data: term, error } = await admin
    .from('academic_terms')
    .select('term_label, academic_year, end_date, is_current')
    .eq('id', termId)
    .maybeSingle();
  if (error) throw new Error(`term: ${error.message}`);
  if (!term?.end_date || term.is_current || String(term.end_date) >= today) return null;
  const everyone = await loadTermStudents(
    admin,
    { id: '', role: 'admin', school_id: null },
    { term: term.term_label, period: term.academic_year },
    { includeRoster: true },
  );
  const students = everyone.filter((s) => s.placement.school_id === schoolId);
  return students.length ? students : null;
}

export async function loadTermStudents(
  admin: SupabaseClient<any>,
  caller: { id: string; role: string; school_id: string | null },
  session: { term: string; period: string },
  opts?: { includeRoster?: boolean },
): Promise<TermStudent[]> {
  const term = normalizeTermLabel(session.term);
  const period = normalizePeriodLabel(session.period);
  const { data: termRow, error: termError } = await admin
    .from('academic_terms')
    .select('id, end_date')
    .eq('term_label', term)
    .eq('academic_year', period)
    .maybeSingle();
  if (termError) throw new Error(`term: ${termError.message}`);
  const termId = (termRow as { id?: string } | null)?.id ?? null;
  const filter = coverageSessionOrFilter({ termId, termLabel: term, periodLabel: period });
  if (!filter) return [];

  const [reports, rosters, classes] = await Promise.all([
    all<TermReport>(
      admin.from('student_progress_reports').select(REPORT_COLUMNS).or(filter)
        .not('student_id', 'is', null).order('id'),
      'reports',
    ),
    termId
      ? all<TermRosterRow>(
        admin.from('class_term_rosters').select('student_id, class_id, class_name, term_id, school_id, status, started_at, ended_at')
          // Active first: a learner who changed class in the term is placed where they ended up.
          .eq('term_id', termId).order('status').order('updated_at', { ascending: false }).order('id'),
        'term roster',
      )
      : Promise.resolve([] as TermRosterRow[]),
    all<TermClassRow>(admin.from('classes').select('id, name, school_id, teacher_id').order('id'), 'classes'),
  ]);

  const ids = [...new Set([
    ...reports.map((r) => r.student_id),
    ...(opts?.includeRoster ? rosters.map((r) => r.student_id) : []),
  ].filter(Boolean) as string[])];
  const { data: learners, error: learnersError } = await fetchRowsByIds<TermLearner>(ids, (batch) => admin
    .from('portal_users')
    .select('id, full_name, email, gender, grade, school_id, school_name, section_class, class_id, is_active, enrollment_type, profile_image_url')
    .in('id', batch)
    .eq('role', 'student')
    .neq('is_deleted', true));
  if (learnersError) throw new Error(`students: ${learnersError.message}`);

  const viewer: TermViewer = { role: caller.role, id: caller.id, schoolIds: caller.school_id ? [caller.school_id] : [], classIds: [] };
  if (caller.role === 'teacher') {
    const isolated = await isTeacherIsolationOn(admin);
    const scope = await getTeacherClassScope(admin, caller.id, caller.school_id, !isolated);
    viewer.schoolIds = scope.assignedSchoolIds;
    viewer.classIds = scope.classIds;
    viewer.wholeSchool = !isolated;
  }

  return buildTermStudents({
    learners, reports, rosters, classes, termEnd: (termRow as { end_date?: string } | null)?.end_date ?? null,
  })
    .filter((s) => opts?.includeRoster || s.reports.length > 0)
    .filter((s) => canSeeTermStudent(viewer, s));
}
