/**
 * One topic a week, in every school. A class that meets twice learns the topic in the first period and
 * works on that week's project in the second, so all schools stay on the same week and nobody makes a second
 * set of lessons. The timetable alone says how many periods a class has.
 *
 * Only a short intensive course has more than one lesson of its own in a week: its plan stores them, or it
 * meets three times a week or more.
 */
import { inOrder, sayTime, type Meeting } from '@/lib/timetable/class-times';

const sessionOf = (row: any) => Math.floor(Number(row?.session ?? row?.session_number ?? 1)) || 1;

/** How many different lessons the plan has in one week. */
export function lessonsInWeek(planData: unknown, sessionsPerWeek: unknown): number {
  const weeks = Array.isArray(planData) ? planData : (planData as { weeks?: unknown } | null)?.weeks;
  const stored = Array.isArray(weeks) ? Math.max(1, ...weeks.map(sessionOf)) : 1;
  if (stored > 1) return Math.min(7, stored);
  const asked = Math.floor(Number(sessionsPerWeek)) || 1;
  return asked > 2 ? Math.min(7, asked) : 1;
}

export type PeriodStep = { period: number; when: string; job: 'lesson' | 'project' };

/** What each period of the week is for. */
export function periodSteps(meetings: readonly Meeting[]): PeriodStep[] {
  return [...meetings].sort(inOrder).map((m, i) => ({
    period: i + 1, when: `${m.day}${m.start ? ` ${sayTime(m.start)}` : ''}`, job: i === 0 ? 'lesson' : 'project',
  }));
}

/** The project period that a register belongs to: the last topic taught, when its project time is not recorded yet. */
export function projectPeriodWeek(
  weeks: ReadonlyArray<{ week: number; taught: boolean; carried?: unknown; kind?: string }>,
  held: ReadonlyArray<{ week: number; session: number }>,
  periods: number,
): number | null {
  if (periods < 2) return null;
  const last = weeks.filter((w) => w.taught && !w.carried && (!w.kind || w.kind === 'lesson' || w.kind === 'project')).at(-1);
  if (!last) return null;
  return held.filter((h) => h.week === last.week && h.session > 1).length < periods - 1 ? last.week : null;
}

/** The lesson meetings of some classes, from the timetable. */
export async function loadPeriods(db: any, classIds: readonly string[]): Promise<Map<string, Meeting[]>> {
  const out = new Map<string, Meeting[]>();
  for (let i = 0; i < classIds.length; i += 100) {
    const { data, error } = await db.from('timetable_slots').select('class_id, day_of_week, start_time, end_time').in('class_id', classIds.slice(i, i + 100));
    if (error) throw new Error(error.message);
    for (const s of data ?? []) {
      out.set(s.class_id, [...(out.get(s.class_id) ?? []), { day: s.day_of_week, start: String(s.start_time ?? '').slice(0, 5), end: String(s.end_time ?? '').slice(0, 5) }]);
    }
  }
  for (const list of out.values()) list.sort(inOrder);
  return out;
}
