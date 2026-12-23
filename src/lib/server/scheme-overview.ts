import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { isClosedClass } from '@/lib/classes/naming';
import { byNeed, fromLastTerm, schemeCoverage, schemePosition, schemeWeeks, taughtWeeks, weeksLeftInTerm, type CoverageRow } from '@/lib/academic/term-scheme';

/**
 * Every open class this term and how much of its scheme is covered, most urgent first.
 * It reads the same plans and the same taught weeks as the scheme itself.
 */
export async function schemeOverview(admin: any): Promise<{ termLabel: string; rows: CoverageRow[] }> {
  const { data: terms, error: termError } = await admin.from('academic_terms')
    .select('id, academic_year, term_label, start_date, end_date, is_current').order('start_date', { ascending: false });
  if (termError) throw termError;
  const now = (terms ?? []).find((term: any) => term.is_current);
  if (!now) return { termLabel: '', rows: [] };
  const last = (terms ?? []).find((term: any) => term.academic_year === now.academic_year && term.start_date < now.start_date);

  const [classes, plans, untimed] = await Promise.all([
    allRows<any>(admin.from('classes').select('id, name, status, school_id, schools(name, status), teacher:portal_users!classes_teacher_id_fkey(full_name)').order('name')),
    allRows<any>(admin.from('lesson_plans').select('id, class_id, course_id, term_id, term_start, sessions_per_week, courses!lesson_plans_course_id_fkey(title)')
      .eq('status', 'published').not('class_id', 'is', null).in('term_id', [now.id, last?.id].filter(Boolean))),
    // Holiday programmes have topics of their own and do not follow the school terms.
    allRows<any>(admin.from('lesson_plans').select('id, class_id').eq('status', 'published').not('class_id', 'is', null).is('term_id', null)),
]);
  if (classes.error) throw classes.error;
  if (plans.error) throw plans.error;
  if (untimed.error) throw untimed.error;
  const open = new Map<string, any>((classes.data ?? []).filter((row: any) => !isClosedClass(row) && row.schools?.status === 'approved').map((row: any) => [row.id, row]));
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
  const done = (plan: any) => taughtWeeks(lessons.get(plan.id) ?? [], plan.sessions_per_week);

const about = (cls: any) => ({ classId: cls.id, className: cls.name, schoolId: cls.school_id, schoolName: cls.schools?.name ?? '', teacher: cls.teacher?.full_name ?? '' });
  const rows: CoverageRow[] = used.filter((plan: any) => plan.term_id === now.id).map((plan: any) => {
    const start = plan.term_start ?? now.start_date ?? null;
    const weeks = schemeWeeks(body.get(plan.id), start, done(plan));
    const earlier = used.filter((old: any) => old.term_id === last?.id && old.class_id === plan.class_id && old.course_id === plan.course_id);
    const left = fromLastTerm(earlier.map((old: any) => ({ id: old.id, planData: body.get(old.id), taught: done(old) })), last?.term_label ?? '');
return {
      id: plan.id, ...about(open.get(plan.class_id)), courseTitle: plan.courses?.title ?? '',
      coverage: schemeCoverage({ weeks, ...schemePosition(weeks, start), weeksLeft: weeksLeftInTerm(start, now.end_date), ...left }),
    };
  });
  const planned = new Set([...rows.map((row) => row.classId), ...(untimed.data ?? []).map((plan: any) => plan.class_id)]);
  for (const cls of open.values()) {
    if (!planned.has(cls.id)) {
      rows.push({ id: null, ...about(cls), courseTitle: '', coverage: schemeCoverage({ weeks: [], currentWeek: null, state: 'undated' }) });
    }
  }
  return { termLabel: `${now.term_label} ${now.academic_year}`, rows: rows.sort(byNeed) };
}
