import { lessonsInWeek } from '@/lib/academic/week-periods';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { isClosedClass } from '@/lib/classes/naming';
import { partOfPlan } from '@/lib/academic/course-part';
import { byNeed, fromLastTerm, nextTermGaps, planProgress, schemeCoverage, schemePosition, schemeWeeks, taughtWeeks, weeksLeftInTerm, type CoverageRow, type NextTermGap } from '@/lib/academic/term-scheme';

/** Weeks taught by each class in each term it had a plan, keyed "class:term". The same count as the scheme itself. */
export async function weeksByTerm(admin: any, classIds: readonly string[]): Promise<Map<string, { taught: number; total: number; open: number }>> {
  const out = new Map<string, { taught: number; total: number; open: number }>();
  const plans = await fetchRowsByIds<any>(classIds, (some) => allRows<any>(admin.from('lesson_plans').select('id, class_id, term_id, term_start, sessions_per_week, plan_data, academic_terms!lesson_plans_term_id_fkey(start_date)').eq('status', 'published').not('term_id', 'is', null).in('class_id', some).order('id')), 40);
  if (plans.error) throw plans.error;
  const held = await fetchRowsByIds<any>(plans.data.map((p) => p.id), (some) => admin.from('class_lesson_delivery').select('lesson_plan_id, week_number, session_number').eq('status', 'delivered').in('lesson_plan_id', some));
  if (held.error) throw held.error;
  for (const plan of plans.data) {
    const start = plan.term_start ?? [plan.academic_terms].flat()[0]?.start_date ?? null;
    const weeks = schemeWeeks(plan.plan_data, start, taughtWeeks(held.data.filter((row) => row.lesson_plan_id === plan.id), plan));
    const one = planProgress({ weeks, ...schemePosition(weeks, start) }, lessonsInWeek(plan.plan_data, plan.sessions_per_week));
    const key = `${plan.class_id}:${plan.term_id}`, sum = out.get(key) ?? { taught: 0, total: 0, open: 0 };
    out.set(key, { taught: sum.taught + one.taught, total: sum.total + one.total, open: sum.open + one.confirm.length });
  }
  return out;
}

/**
 * Every open class this term and how much of its scheme is covered, most urgent first.
 * Give school ids to see only those schools. It reads the same plans and the same taught weeks as the scheme itself.
 */
export async function schemeOverview(admin: any, schoolIds: readonly string[] | null = null, want: { nextTerm: boolean } = { nextTerm: true }): Promise<{ termLabel: string; rows: CoverageRow[]; nextTerm?: { label: string; starts: string; gaps: NextTermGap[] } | null }> {
  const { data: terms, error: termError } = await admin.from('academic_terms')
    .select('id, academic_year, term_label, term_number, start_date, end_date, is_current').order('start_date', { ascending: false });
  if (termError) throw termError;
  const now = (terms ?? []).find((term: any) => term.is_current);
  if (!now) return { termLabel: '', rows: [] };
  const last = (terms ?? []).find((term: any) => term.academic_year === now.academic_year && term.start_date < now.start_date);

  const next = want.nextTerm && (terms ?? []).find((term: any) => term.academic_year === now.academic_year && term.term_number === now.term_number + 1);

  const [classes, plans, untimed, drafts, adoptions] = await Promise.all([
    allRows<any>(admin.from('classes').select('id, name, status, school_id, teacher_id, schools(name, status), teacher:portal_users!classes_teacher_id_fkey(full_name)').order('name')),
    allRows<any>(admin.from('lesson_plans').select('id, class_id, course_id, term_id, term_start, sessions_per_week, courses!lesson_plans_course_id_fkey(title)')
      .eq('status', 'published').not('class_id', 'is', null).in('term_id', [now.id, last?.id].filter(Boolean))),
    // Holiday programmes have topics of their own and do not follow the school terms.
    allRows<any>(admin.from('lesson_plans').select('id, class_id').eq('status', 'published').not('class_id', 'is', null).is('term_id', null)),
    allRows<any>(admin.from('lesson_plans').select('id, class_id').eq('status', 'draft').eq('term_id', now.id)),
    next ? allRows<any>(admin.from('academic_curriculum_adoptions').select('id, school_id, course_id, release_id, effective_term_number')
      .eq('status', 'active').eq('academic_session', now.academic_year).lte('effective_term_number', next.term_number)) : { data: [], error: null },
  ]);
  if (classes.error) throw classes.error;
  if (plans.error) throw plans.error;
  if (untimed.error) throw untimed.error;
  if (drafts.error ?? adoptions.error) throw drafts.error ?? adoptions.error;
  const open = new Map<string, any>((classes.data ?? []).filter((row: any) => !isClosedClass(row) && row.schools?.status === 'approved' && (!schoolIds || schoolIds.includes(row.school_id))).map((row: any) => [row.id, row]));
  const used = (plans.data ?? []).filter((plan: any) => open.has(plan.class_id));
  const ids = used.map((plan: any) => plan.id);
  const [bodies, taught] = await Promise.all([
    fetchRowsByIds<any>(ids, (batch) => admin.from('lesson_plans').select('id, plan_data').in('id', batch), 20),
    fetchRowsByIds<any>(ids, (batch) => admin.from('class_lesson_delivery').select('lesson_plan_id, week_number, session_number').eq('status', 'delivered').in('lesson_plan_id', batch)),
  ]);
  if (bodies.error) throw bodies.error;
  // A failed read must not accuse every class of teaching nothing.
  if (taught.error) throw taught.error;
  const body = new Map<string, unknown>(bodies.data.map((row) => [row.id, row.plan_data]));
  const lessons = new Map<string, any[]>();
  for (const row of taught.data) lessons.set(row.lesson_plan_id, [...(lessons.get(row.lesson_plan_id) ?? []), row]);
  const done = (plan: any) => taughtWeeks(lessons.get(plan.id) ?? [], { plan_data: body.get(plan.id), sessions_per_week: plan.sessions_per_week });

  const about = (cls: any) => ({ teacherId: cls.teacher_id ?? null, classId: cls.id, className: cls.name, schoolId: cls.school_id, schoolName: cls.schools?.name ?? '', teacher: cls.teacher?.full_name ?? '' });
  const rows: CoverageRow[] = used.filter((plan: any) => plan.term_id === now.id).map((plan: any) => {
    const start = plan.term_start ?? now.start_date ?? null;
    const weeks = schemeWeeks(body.get(plan.id), start, done(plan));
    const earlier = used.filter((old: any) => old.term_id === last?.id && old.class_id === plan.class_id && old.course_id === plan.course_id);
    const left = fromLastTerm(earlier.map((old: any) => ({ id: old.id, planData: body.get(old.id), taught: done(old) })), last?.term_label ?? '');
    const at = schemePosition(weeks, start);
    return {
      id: plan.id, progress: planProgress({ weeks, ...at }, lessonsInWeek(body.get(plan.id), plan.sessions_per_week)), ...about(open.get(plan.class_id)), courseTitle: plan.courses?.title ?? '',
      coverage: schemeCoverage({ weeks, ...at, weeksLeft: weeksLeftInTerm(start, now.end_date), ...left }),
    };
  });
  const planned = new Set([...rows.map((row) => row.classId), ...(untimed.data ?? []).map((plan: any) => plan.class_id)]);
  const waiting = new Set((drafts.data ?? []).map((plan: any) => plan.class_id));
  for (const cls of open.values()) {
    if (!planned.has(cls.id)) {
      const coverage = schemeCoverage({ weeks: [], currentWeek: null, state: 'undated' });
      if (waiting.has(cls.id)) coverage.words = 'Topics are ready but not published yet.';
      rows.push({ id: null, ...about(cls), courseTitle: '', coverage });
    }
  }
  return { termLabel: `${now.term_label} ${now.academic_year}`, rows: rows.sort(byNeed), nextTerm: await beforeNextTerm() };

  /** What must be released before the next term begins, or those classes start it with no topics. */
  async function beforeNextTerm() {
    if (!next) return null;
    // The newest edition a school has for a course is the one its next plan is made from.
    const adopted = new Map<string, any>();
    for (const row of [...(adoptions.data ?? [])].sort((a: any, b: any) => a.effective_term_number - b.effective_term_number)) {
      adopted.set(`${row.school_id}:${row.course_id}`, row.release_id);
    }
    const releases = await fetchRowsByIds<any>([...new Set(adopted.values())], (batch) =>
      admin.from('academic_curriculum_releases').select('id, terms:content->terms').in('id', batch));
    if (releases.error) throw releases.error;
    const courses = [...new Set(used.map((plan: any) => plan.course_id).filter(Boolean))] as string[];
    const written = await fetchRowsByIds<any>(courses, (batch) => admin.from('course_curricula').select('id, course_id, content').is('school_id', null).in('course_id', batch));
    if (written.error) throw written.error;
    const main = new Map(written.data.map((row: any) => [row.course_id, row.content]));
    const terms = new Map(releases.data.map((row: any) => [row.id, row.terms]));
    const gaps = nextTermGaps(used.filter((plan: any) => plan.term_id === now.id).map((plan: any) => ({
      courseId: plan.course_id, courseTitle: plan.courses?.title ?? 'This course',
      terms: terms.get(adopted.get(`${open.get(plan.class_id).school_id}:${plan.course_id}`)) ?? [],
      main: main.get(plan.course_id),
      nextPart: partOfPlan(body.get(plan.id), now.term_number) + 1,
    })));
    return { label: next.term_label as string, starts: next.start_date as string, gaps };
  }
}
