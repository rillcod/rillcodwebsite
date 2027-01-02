import type { SupabaseClient } from '@supabase/supabase-js';
import { watToday } from '@/lib/notifications/term-window';

/**
 * Which weeks of the term, and which day, each kind of automatic message may go.
 *
 * The office picks them on the Automation page and every job asks `goesNow` before it
 * starts, so a kind of message cannot be listed there without obeying the choice.
 * No weeks picked means every week, and no day means any day: how it worked before.
 */
export type Timing = { weeks: number[]; day: number | null };
export type TimedMessage = keyof typeof TIMED_MESSAGES;

/** `day: 'from'` goes once in a picked week, starting that day. `false` has its own reason for the day. */
export const TIMED_MESSAGES = {
  parent_update: { label: 'How your child is doing', when: 'In the first days of each month', day: 'from' },
  week_done: { label: 'Your child finished a week', when: 'When the teacher marks a week as taught', day: false },
  missed_class: { label: 'A class your child missed', when: 'When its recording is ready', day: false },
  help_hour: { label: 'The help hour is starting', when: 'When the help hour starts', day: false },
  family_fees: { label: 'Fee reminders to families', when: 'When a fee is due', day: 'on' },
  school_fees: { label: 'Fee reminders to schools', when: 'Weeks 6, 7 and 8 of that school’s term', day: false },
  assignment_reminders: { label: 'Assignment and exam reminders', when: 'The day before', day: false },
  streaks: { label: 'Learning streak reminders', when: 'Daily in term time', day: 'on' },
  parent_invites: { label: 'Invitations to parents', when: 'Each morning', day: 'on' },
  lead_nurture: { label: 'Emails to interested families', when: 'Spread over their first month', day: false },
  form_followup: { label: 'Form follow-up', when: 'One week and three weeks after the form', day: 'on' },
} as const satisfies Record<string, { label: string; when: string; day: 'from' | 'on' | false }>;

export const TIMED_KEYS = Object.keys(TIMED_MESSAGES) as TimedMessage[];
export const MAX_TERM_WEEKS = 16;
/** Each school term has room to record three fee reminders, so no more than three weeks. */
export const MOST_WEEKS: Partial<Record<TimedMessage, number>> = { school_fees: 3 };
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export const ANY_TIME: Timing = { weeks: [], day: null };

export type TermDates = { term_label: string | null; academic_year: string | null; start_date: string | null; end_date: string | null };

const DAY_MS = 86_400_000;
const noon = (day: string) => new Date(`${day.slice(0, 10)}T12:00:00Z`).getTime();
const addDays = (day: string, n: number) => new Date(noon(day) + n * DAY_MS).toISOString().slice(0, 10);
const weekday = (day: string) => new Date(noon(day)).getUTCDay();

/** The term and its week on a given day, or null in the holidays. */
export function termWeekOn(terms: readonly TermDates[], today: string): { term: TermDates; week: number } | null {
  const term = terms.find((t) => t.start_date && t.end_date && t.start_date.slice(0, 10) <= today && today <= t.end_date.slice(0, 10));
  return term ? { term, week: Math.floor((noon(today) - noon(term.start_date!)) / (7 * DAY_MS)) + 1 } : null;
}

export function parseTimings(raw: unknown): Record<TimedMessage, Timing> {
  const from = raw === undefined ? {} : raw;
  if (!from || typeof from !== 'object' || Array.isArray(from)) throw new Error('The weeks chosen for messages are invalid.');
  return Object.fromEntries(TIMED_KEYS.map((key) => {
    const said = (from as Record<string, any>)[key];
    if (said === undefined) return [key, { ...ANY_TIME }];
    const weeks = said?.weeks;
    const day = said?.day ?? null;
    if (!Array.isArray(weeks) || weeks.some((w) => !Number.isInteger(w) || w < 1 || w > MAX_TERM_WEEKS)) throw new Error(`${TIMED_MESSAGES[key].label}: choose weeks from 1 to ${MAX_TERM_WEEKS}.`);
    const most = MOST_WEEKS[key];
    if (most && new Set(weeks).size > most) throw new Error(`${TIMED_MESSAGES[key].label}: choose at most ${most} weeks.`);
    if (day !== null && (!TIMED_MESSAGES[key].day || !Number.isInteger(day) || day < 0 || day > 6)) throw new Error(`${TIMED_MESSAGES[key].label}: choose a day from the list.`);
    return [key, { weeks: [...new Set(weeks as number[])].sort((a, b) => a - b), day }];
  })) as Record<TimedMessage, Timing>;
}

/** May this kind of message go today? In the holidays only when no week was picked. */
export function goesOn(key: TimedMessage, timing: Timing, terms: readonly TermDates[], today: string): boolean {
  const now = termWeekOn(terms, today);
  if (timing.weeks.length && (!now || !timing.weeks.includes(now.week))) return false;
  if (timing.day === null) return true;
  if (TIMED_MESSAGES[key].day === 'from') {
    // Once in a picked week, from that day on, so a slow or missed run finishes the next day.
    if (!now || !timing.weeks.length) return true;
    const weekStart = addDays(now.term.start_date!, (now.week - 1) * 7);
    const chosen = (timing.day - weekday(weekStart) + 7) % 7;
    return (noon(today) - noon(weekStart)) / DAY_MS >= chosen;
  }
  return weekday(today) === timing.day;
}

/** The first day from today on which it may go, for showing beside the choice. */
export function nextDay(key: TimedMessage, timing: Timing, terms: readonly TermDates[], today: string): string | null {
  for (let i = 0; i < 200; i += 1) {
    const day = addDays(today, i);
    if (goesOn(key, timing, terms, day)) return day;
  }
  return null;
}

export async function loadTermDates(db: SupabaseClient<any>): Promise<TermDates[]> {
  const { data, error } = await db.from('academic_terms').select('term_label, academic_year, start_date, end_date').order('start_date');
  if (error) throw new Error(`Academic calendar unavailable: ${error.message}`);
  return (data ?? []) as TermDates[];
}

export async function goesNow(db: SupabaseClient<any>, key: TimedMessage, timing: Timing, now = new Date()): Promise<boolean> {
  if (!timing.weeks.length && timing.day === null) return true;
  return goesOn(key, timing, timing.weeks.length ? await loadTermDates(db) : [], watToday(now));
}

/** Is this week of the school's own term one for a fee reminder, and is it the first, second or third? */
export function schoolFeeTurn(timing: Timing, week: number): 1 | 2 | 3 | null {
  const turn = (timing.weeks.length ? timing.weeks : [6, 7, 8]).indexOf(week) + 1;
  return turn === 1 || turn === 2 || turn === 3 ? turn : null;
}

/** What a job answers when today is not one of its days. */
export const NOT_THIS_WEEK = { success: true, skipped: true, reason: 'not_in_chosen_weeks', sent: 0 } as const;
