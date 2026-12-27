import { contentForPart, partOfPlan, partPlace } from '@/lib/academic/course-part';
import { planDataForTerm, type FineTunedWeek, type ReleaseContent } from '@/lib/academic/plan-from-release';
import { resolveOfficialCurriculumDirection } from '@/lib/curriculum/official-direction';
import { schoolCalendarDate } from '@/lib/timetable/sessions-from-slots';

const words = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const DAY = 86_400_000;

/**
 * Better writing for weeks a class has not reached. A week is taken from the newer release only when
 * the topic is the same, the week is still ahead, nobody changed it, and nothing was made or taught for it.
 * A different topic is never swapped in during a term: it waits for the next plan.
 */
export function betterWording(input: {
  weeks: readonly FineTunedWeek[]; newer: readonly FineTunedWeek[]; termStart: string | null; today: string; used: ReadonlySet<number>;
}): { weeks: FineTunedWeek[]; changed: number[] } {
  const changed = new Set<number>();
  if (!input.termStart) return { weeks: [...input.weeks], changed: [] };
  const start = Date.parse(input.termStart);
  const weeks = input.weeks.map((row) => {
    const week = Number(row.week);
    const ahead = start + (week - 1) * 7 * DAY > Date.parse(input.today);
    const fresh = input.newer.find((item) => Number(item.week) === week);
    if (!fresh || !ahead || row.is_customized || input.used.has(week)) return row;
    if (!words(row.topic) || words(row.topic) !== words(fresh.topic)) return row;
    const next = { ...row, ...fresh };
    if (JSON.stringify(next) === JSON.stringify(row)) return row;
    changed.add(week);
    return next;
  });
  return { weeks, changed: [...changed] };
}

/** Brings the newest released writing into one class plan. Returns the weeks it improved. */
export async function refreshPlanWording(db: any, input: {
  plan: { id: string; curriculum_release_id: string | null; plan_data: any; metadata: any };
  schoolId: string; offeringId: string | null; courseId: string; session: string | null; termNumber: number | null; termStart: string | null;
}, today = schoolCalendarDate(new Date())): Promise<number[]> {
  const { plan } = input;
  if (!plan.curriculum_release_id || !plan.plan_data?.weeks?.length || !input.termStart) return [];
  const newest: any = await resolveOfficialCurriculumDirection(db, {
    schoolId: input.schoolId, offeringId: input.offeringId, courseId: input.courseId, academicSession: input.session, academicTermNumber: input.termNumber,
  });
  if (!newest || newest.id === plan.curriculum_release_id || plan.metadata?.wording?.release_id === newest.id) return [];
  const part = partOfPlan(plan.plan_data, input.termNumber);
  const place = partPlace(part);
  const fresh = planDataForTerm(contentForPart(newest.content, part) as ReleaseContent, `Term ${place.term}`, place.year);
  if (!fresh || (fresh.source_term !== undefined && fresh.source_term !== place.term)) return [];

  const [taught, lessons, tasks] = await Promise.all([
    db.from('class_lesson_delivery').select('week_number').eq('lesson_plan_id', plan.id),
    db.from('lessons').select('curriculum_week_number').eq('lesson_plan_id', plan.id),
    db.from('assignments').select('curriculum_week_number').eq('lesson_plan_id', plan.id),
  ]);
  const failed = taught.error ?? lessons.error ?? tasks.error;
  if (failed) throw new Error(`Newer wording could not be checked: ${failed.message}`);
  const used = new Set<number>([...taught.data.map((row: any) => Number(row.week_number)), ...[...lessons.data, ...tasks.data].map((row: any) => Number(row.curriculum_week_number))]);
  const { weeks, changed } = betterWording({ weeks: plan.plan_data.weeks, newer: fresh.weeks as FineTunedWeek[], termStart: input.termStart, today, used });
  // The plan stays on the release it was made from; this records which newer one it was compared with.
  const { error } = await db.from('lesson_plans').update({
    ...(changed.length && { plan_data: { ...plan.plan_data, weeks } }),
    metadata: { ...(plan.metadata ?? {}), wording: { release_id: newest.id, weeks: changed, at: new Date().toISOString() } },
    updated_at: new Date().toISOString(),
  }).eq('id', plan.id);
  if (error) throw new Error(`Newer wording could not be saved: ${error.message}`);
  return changed;
}
