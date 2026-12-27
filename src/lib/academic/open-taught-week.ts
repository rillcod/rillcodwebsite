import { teachingIsOver } from '@/lib/academic/generation-ops';
import { releasePreparedWeek } from '@/lib/academic/release-week-content';
import { canonicalMeetingSession } from '@/lib/academic/session-identity';
import { allRows } from '@/lib/supabase/fetch-all-rows';

export type TaughtSlot = { week: number; session: number };
export type TaughtWork = { opened: TaughtSlot[]; waiting: TaughtSlot[]; note: string | null };

const DAY = 86_400_000;
/** A week ticked longer ago than this is left alone, so old weeks never come back to life. */
export const RETRY_DAYS = 14;
const slotKey = (slot: { week: number; session: number }) => `${slot.week}:${slot.session}`;

/** Work that opens after its own date would arrive late already, so it gets fresh time: a week, or two for a project. */
export function freshDueDate(due: string | null | undefined, project: boolean, now: Date): string | null {
  if (!due || new Date(due).getTime() > now.getTime() + 2 * DAY) return null;
  return new Date(now.getTime() + (project ? 14 : 7) * DAY).toISOString();
}

/** Weeks a person closed on purpose. The latest word wins, so sharing it again lifts the hold. */
export function heldSlots(events: Array<{ action: string; new_values: any }>): Set<string> {
  const held = new Set<string>();
  const seen = new Set<string>();
  for (const event of events) {
    const key = `${event.new_values?.week_number}:${event.new_values?.session_number ?? 1}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (event.action === 'hold_teaching_package') held.add(key);
  }
  return held;
}

export function taughtNote(opened: TaughtSlot[], waiting: TaughtSlot[]): string | null {
  const weeks = (slots: TaughtSlot[]) => {
    const list = [...new Set(slots.map((slot) => slot.week))].sort((a, b) => a - b);
    return `${list.length === 1 ? 'Week' : 'Weeks'} ${list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]}`;
  };
  const lines = [
    opened.length ? `Learners can now see the work for ${weeks(opened)}.` : '',
    waiting.length ? `The work for ${weeks(waiting)} is still being prepared. It will open by itself when it is ready.` : '',
  ].filter(Boolean);
  return lines.length ? lines.join(' ') : null;
}

/**
 * A week marked as taught opens its lesson, cards, home practice and project for the class.
 * Never throws: the tick is already saved, and the daily job tries again.
 */
export async function openTaughtWork(db: any, planId: string, slots: TaughtSlot[], now = new Date()): Promise<TaughtWork> {
  const none: TaughtWork = { opened: [], waiting: [], note: null };
  if (!planId || !slots.length) return none;
  try {
    const [plan, work, events] = await Promise.all([
      db.from('lesson_plans').select('status, term_end, classes!lesson_plans_class_id_fkey(status), academic_offering_periods(ends_on)').eq('id', planId).maybeSingle(),
      db.from('assignments').select('id, assignment_type, due_date, curriculum_week_number, session_number').eq('lesson_plan_id', planId).eq('is_active', false),
      db.from('audit_logs').select('action, new_values').eq('resource_id', planId).in('action', ['hold_teaching_package', 'release_teaching_package']).order('created_at', { ascending: false }).limit(200),
    ]);
    const problem = plan.error ?? work.error ?? events.error;
    if (problem) throw new Error(problem.message);
    if (!plan.data || plan.data.status === 'archived') return none;
    if (teachingIsOver({
      classStatus: [plan.data.classes].flat()[0]?.status,
      termEnd: plan.data.term_end,
      periodEnd: [plan.data.academic_offering_periods].flat()[0]?.ends_on ?? null,
      today: now.toISOString().slice(0, 10),
    })) return none;

    const held = heldSlots(events.data ?? []);
    const wanted = [...new Map(slots.map((slot) => [slotKey(slot), slot])).values()]
      .filter((slot) => !held.has(slotKey(slot)))
      .sort((a, b) => a.week - b.week || a.session - b.session);
    const opened: TaughtSlot[] = [];
    const waiting: TaughtSlot[] = [];

    for (const slot of wanted) {
      const mine = (work.data ?? []).filter((row: any) => row.curriculum_week_number === slot.week && (row.session_number ?? 1) === canonicalMeetingSession(slot.session));
      if (!mine.length) continue;
      for (const row of mine) {
        const due = freshDueDate(row.due_date, String(row.assignment_type).toLowerCase() === 'project', now);
        if (!due) continue;
        const moved = await db.from('assignments').update({ due_date: due }).eq('id', row.id).eq('is_active', false);
        if (moved.error) throw new Error(moved.error.message);
      }
      // A teacher catching up on many weeks at once sends one lot of alerts, for the newest week.
      const result = await releasePreparedWeek({ planId, week: slot.week, session: slot.session, now: now.toISOString(), notify: slot === wanted.at(-1) });
      if (result.error) {
        console.warn('[taught-week] not opened yet', { planId, ...slot, why: result.error });
        waiting.push(slot);
      } else if (result.assignments_released || result.lessons_released) opened.push(slot);
    }
    return { opened, waiting, note: taughtNote(opened, waiting) };
  } catch (error) {
    console.error('[taught-week] could not open the work', { planId, error });
    return none;
  }
}

/** The daily second try, for weeks that were taught before their work was ready. */
export async function openWaitingTaughtWork(db: any, now = new Date()): Promise<{ opened: number; waiting: number }> {
  const since = new Date(now.getTime() - RETRY_DAYS * DAY).toISOString();
  const taught = await allRows<any>(db.from('class_lesson_delivery').select('id, lesson_plan_id, week_number, session_number').eq('status', 'delivered').gte('delivered_at', since));
  if (taught.error) throw new Error(taught.error.message);
  const plans = new Map<string, TaughtSlot[]>();
  for (const row of taught.data ?? []) {
    if (!row.lesson_plan_id) continue;
    plans.set(row.lesson_plan_id, [...(plans.get(row.lesson_plan_id) ?? []), { week: row.week_number, session: row.session_number ?? 1 }]);
  }
  let opened = 0;
  let waiting = 0;
  for (const [planId, slots] of plans) {
    const result = await openTaughtWork(db, planId, slots, now);
    opened += result.opened.length;
    waiting += result.waiting.length;
  }
  return { opened, waiting };
}
