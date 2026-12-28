import { lessonsInWeek } from '@/lib/academic/week-periods';
import { learnerViews } from '@/lib/programmes/places';
import { partOfPlan } from '@/lib/academic/course-part';
import { planProgress, schemePosition, schemeWeeks, taughtWeeks } from '@/lib/academic/term-scheme';
import { isFinalCbtScore } from '@/lib/cbt/final-score';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import type { LearningPathCardItem } from '@/components/progression/LearningPathCard';

export type LearnerCourse = LearningPathCardItem & { student_id: string };

/** Each learner's course this term, read from their class's own plan. Results are shown only once they are published. */
export async function learnerCourses(admin: any, studentIds: string[]): Promise<LearnerCourse[]> {
  const must = <T,>(read: { data: T; error: any }): T => { if (read.error) throw read.error; return read.data; };
  const homes = must(await fetchRowsByIds<any>(studentIds, (ids) => admin.from('portal_users').select('id, class_id').in('id', ids)));
  // One line for each class a learner is in, so a programme beside school shows as its own course.
  const learners: { id: string; class_id: string | null }[] = (await Promise.all(homes.map((home) => learnerViews<{ id: string; class_id: string | null }>(admin, home)))).flat();
  const classIds = [...new Set(learners.map((row) => row.class_id).filter(Boolean))] as string[];
  if (!classIds.length) return [];

  const [plans, terms, modes] = await Promise.all([
    fetchRowsByIds<any>(classIds, (ids) => admin.from('lesson_plans')
      .select('id, class_id, course_id, term_id, term, term_start, sessions_per_week, plan_data, courses!lesson_plans_course_id_fkey(title, programs(name)), curriculum_release_id')
      .eq('status', 'published').in('class_id', ids), 20),
    admin.from('academic_terms').select('id, academic_year, term_label, term_number, start_date, is_current'),
    admin.from('progression_path_visibility').select('class_id, student_id, mode').or(`class_id.in.(${classIds.join(',')}),student_id.in.(${studentIds.join(',')})`),
  ]);
  const termOf = new Map<string, any>((must<any[]>(terms) ?? []).map((term) => [term.id, term]));
  const hidden = must<any[]>(modes) ?? [];
  const byClass = new Map<string, any[]>();
  for (const plan of must(plans)) byClass.set(plan.class_id, [...(byClass.get(plan.class_id) ?? []), plan]);
  // This term's plans. A class with none keeps showing its latest one, or its holiday programme.
  const starts = (plan: any) => String(termOf.get(plan.term_id)?.start_date ?? '');
  for (const [id, list] of byClass) {
    const current = list.filter((plan) => termOf.get(plan.term_id)?.is_current);
    const newest = list.map(starts).sort().at(-1);
    byClass.set(id, current.length ? current : list.filter((plan) => starts(plan) === newest));
  }
  const used = [...byClass.values()].flat();
  const releaseIds = [...new Set(used.map((plan) => plan.curriculum_release_id).filter(Boolean))] as string[];
  const [taught, releases, work, papers, reports] = await Promise.all([
    fetchRowsByIds<any>(used.map((plan) => plan.id), (ids) => admin.from('class_lesson_delivery').select('lesson_plan_id, week_number, session_number').eq('status', 'delivered').in('lesson_plan_id', ids)),
    fetchRowsByIds<any>(releaseIds, (ids) => admin.from('academic_curriculum_releases').select('id, terms:content->terms').in('id', ids)),
    fetchRowsByIds<any>(studentIds, (ids) => allRows<any>(admin.from('assignment_submissions').select('id, portal_user_id, assignments!assignment_submissions_assignment_id_fkey(term_id)').not('grade', 'is', null).in('portal_user_id', ids))),
    fetchRowsByIds<any>(studentIds, (ids) => allRows<any>(admin.from('cbt_sessions').select('id, user_id, status, needs_grading, cbt_exams(term_id)').in('user_id', ids))),
    fetchRowsByIds<any>(studentIds, (ids) => allRows<any>(admin.from('student_progress_reports').select('id, student_id, course_id, term_id, overall_grade, overall_score').eq('is_published', true).in('student_id', ids))),
  ]);
  const lessons = must(taught);
  const parts = new Map(must(releases).map((row) => [row.id, Array.isArray(row.terms) ? row.terms.length : 0]));
  const marked = [
    ...must(work).map((row) => ({ who: row.portal_user_id, term: row.assignments?.term_id })),
    ...must(papers).filter(isFinalCbtScore).map((row) => ({ who: row.user_id, term: row.cbt_exams?.term_id })),
  ];
  const results = must(reports);

  return learners.flatMap((learner) => (byClass.get(learner.class_id ?? '') ?? []).map((plan): LearnerCourse => {
    const term = termOf.get(plan.term_id);
    const start = plan.term_start ?? term?.start_date ?? null;
    const weeks = schemeWeeks(plan.plan_data, start, taughtWeeks(lessons.filter((row) => row.lesson_plan_id === plan.id), plan));
    const progress = planProgress({ weeks, ...schemePosition(weeks, start) }, lessonsInWeek(plan.plan_data, plan.sessions_per_week));
    const mode = hidden.find((row) => row.student_id === learner.id)?.mode ?? hidden.find((row) => !row.student_id && row.class_id === learner.class_id)?.mode;
    const result = results.find((row) => row.student_id === learner.id && row.term_id === plan.term_id && (!row.course_id || row.course_id === plan.course_id));
    const part = term ? partOfPlan(plan.plan_data, term.term_number) : null;
    const of = parts.get(plan.curriculum_release_id) ?? 0;
    return {
      id: `${learner.id}:${plan.id}`,
      student_id: learner.id,
      course_title: plan.courses?.title ?? 'Course',
      program_name: plan.courses?.programs?.name ?? '',
      term_label: term ? `${term.term_label} ${term.academic_year}` : plan.term ?? '',
      part_label: part ? `Part ${part}${of > 1 && of >= part ? ` of ${of}` : ''}` : '',
      weeks_taught: progress.taught,
      weeks_total: progress.total,
      percent: progress.percent,
      last_topic: progress.lastTopic,
      // A class set to show only what is done does not see what comes next.
      next_topic: mode === 'milestone' ? null : progress.nextTopic,
      work_marked: marked.filter((row) => row.who === learner.id && row.term === plan.term_id).length,
      result: result ? { grade: result.overall_grade, score: result.overall_score } : null,
    };
  }));
}
