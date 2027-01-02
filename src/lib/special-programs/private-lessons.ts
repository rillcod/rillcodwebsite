/**
 * Private lessons: one learner, one teacher, the same times every week.
 * The office says when each teacher is free; a family picks from what is still free, so nobody waits for a reply.
 */
import { sayMeetings, WEEK, type Meeting } from '@/lib/timetable/class-times';
import { lagosToday, type SmallGroup } from '@/lib/special-programs/small-group';
import type { SpecialProgramPage } from '@/lib/special-programs/types';

export type LessonTime = { day: string; start: string };
/** `per_week` is left out when the plan follows the page's usual number. Nought months is the free first lesson. */
export type PrivatePlan = { months: number; per_week?: number; fee: number };
export type PrivateTeacher = { id: string; name: string; times: LessonTime[] };
export type PrivateLessons = { minutes: number; per_week: number; /** Minutes of a free first lesson. Left out when there is none. */ trial_minutes?: number; plans: PrivatePlan[]; teachers: PrivateTeacher[] };
/** Something a teacher is already doing: a booked lesson, or a class on their timetable. */
export type Busy = { teacher: string; day: string; start: string; end: string };
export type Booking = { times: LessonTime[]; teacher: string; months: number; from: string; until: string };

export const WEEKS_IN_A_MONTH = 4;
/** A teacher needs time to get ready for a new learner. */
const DAYS_BEFORE_FIRST = 2;
/** A family can pay for the next month this long before the last lesson. */
export const RENEW_DAYS = 14;
const DAY = 86_400_000;

export const privateOf = (page: { content?: SpecialProgramPage['content'] | null }): PrivateLessons | null => page.content?.private ?? null;
export const toMinutes = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
const toTime = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const isDay = (day: string) => (WEEK as readonly string[]).includes(day);
const isTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const rank = (t: LessonTime) => WEEK.indexOf(t.day as (typeof WEEK)[number]) * 1440 + toMinutes(t.start);
const key = (t: LessonTime) => `${t.day} ${t.start}`;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekday = (iso: string) => WEEK[(new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7];

export const lessonEnd = (start: string, minutes: number) => toTime(Math.min(toMinutes(start) + minutes, 1439));
export const asMeetings = (times: readonly LessonTime[], minutes: number): Meeting[] => times.map((t) => ({ day: t.day, start: t.start, end: lessonEnd(t.start, minutes) }));
export const perWeek = (lessons: PrivateLessons, plan: PrivatePlan | null) => plan?.per_week ?? lessons.per_week;
export const lessonsIn = (lessons: PrivateLessons, plan: PrivatePlan) => perWeek(lessons, plan) * WEEKS_IN_A_MONTH * plan.months;
export const freePlan = (lessons: PrivateLessons): PrivatePlan | null => (lessons.trial_minutes ? { months: 0, per_week: 1, fee: 0 } : null);
export const isFree = (plan: { months: number } | null | undefined) => plan?.months === 0;
/** Everything a family can choose, the free lesson first. */
export const allPlans = (lessons: PrivateLessons): PrivatePlan[] => [...(freePlan(lessons) ? [freePlan(lessons)!] : []), ...lessons.plans];
export const planKey = (lessons: PrivateLessons, plan: PrivatePlan) => `${plan.months}x${perWeek(lessons, plan)}`;
export const timesAWeek = (n: number) => (n === 1 ? 'once a week' : n === 2 ? 'twice a week' : `${n} times a week`);
export const TERM_MONTHS = 3;
export const sayPlan = (plan: { months: number }) => (isFree(plan) ? 'Free first lesson' : plan.months === 1 ? '1 month' : plan.months === TERM_MONTHS ? `1 term (${TERM_MONTHS} months)` : `${plan.months} months`);
/** The plans under one heading for each length, so a family first sees "by the month" or "by the term". */
export function plansByLength(plans: readonly PrivatePlan[]): Array<{ months: number; heading: string; plans: PrivatePlan[] }> {
  return [...new Set(plans.map((p) => p.months))].sort((a, b) => a - b).map((months) => ({
    months,
    heading: !months ? '' : months === 1 ? 'Pay by the month' : months === TERM_MONTHS ? `Pay by the term (${TERM_MONTHS} months)` : `Pay for ${months} months`,
    plans: plans.filter((p) => p.months === months),
  }));
}
/** A paid booking, and not a free lesson or somebody still on the payment page. */
export const isPaid = (b: { status: string; booking: Booking }) => b.status !== 'unpaid' && !isFree(b.booking);
export const sayLessons = (times: readonly LessonTime[], minutes: number) => sayMeetings(asMeetings(times, minutes));

const overlaps = (t: LessonTime, minutes: number, b: Busy) =>
  b.day === t.day && toMinutes(t.start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(t.start) + minutes;

/** Each teacher's free times. A teacher without `need` different days left is not offered at all. */
export function freeTimes(lessons: PrivateLessons, busy: readonly Busy[], need = 1): Array<{ teacher: string; times: LessonTime[] }> {
  return lessons.teachers.map((t) => ({
    teacher: t.id,
    times: [...new Map(t.times.filter((x) => isDay(x.day) && isTime(x.start)).map((x) => [key(x), { day: x.day, start: x.start }])).values()]
      .filter((x) => !busy.some((b) => b.teacher === t.id && overlaps(x, lessons.minutes, b))).sort((a, b) => rank(a) - rank(b)),
  })).filter((t) => new Set(t.times.map((x) => x.day)).size >= need);
}

/** What can still be tapped: one teacher must be free for every time picked, on different days. */
export function pickable(every: ReadonlyArray<readonly LessonTime[]>, picked: readonly LessonTime[], need = 1): LessonTime[] {
  const lists = every.filter((times) => new Set(times.map((t) => t.day)).size >= need);
  const days = new Set(picked.map((p) => p.day));
  const fits = lists.filter((times) => picked.every((p) => times.some((t) => key(t) === key(p))));
  return [...new Map(fits.flat().filter((t) => !days.has(t.day)).map((t) => [key(t), t])).values()].sort((a, b) => rank(a) - rank(b));
}

/** Reads the times sent by the form, or null when they are not a full and proper choice. */
export function readTimes(raw: unknown, perWeek: number): LessonTime[] | null {
  if (!Array.isArray(raw) || raw.length !== perWeek) return null;
  const times = raw.map((t) => ({ day: String(t?.day ?? ''), start: String(t?.start ?? '') }));
  if (times.some((t) => !isDay(t.day) || !isTime(t.start)) || new Set(times.map((t) => t.day)).size !== perWeek) return null;
  return times.sort((a, b) => rank(a) - rank(b));
}

/** A teacher who is free for all of them: the one the child already has, else the one with the least to teach. */
export function teacherFor(lessons: PrivateLessons, times: readonly LessonTime[], busy: readonly Busy[], prefer?: string | null): string | null {
  const able = freeTimes(lessons, busy, times.length).filter((t) => times.every((x) => t.times.some((y) => key(y) === key(x)))).map((t) => t.teacher);
  const load = (id: string) => busy.reduce((sum, b) => sum + (b.teacher === id ? toMinutes(b.end) - toMinutes(b.start) : 0), 0);
  return able.find((id) => id === prefer) ?? [...able].sort((a, b) => load(a) - load(b))[0] ?? null;
}

/** Something on a teacher's week, in words the office knows. */
export type Taught = { day: string; start: string; end: string; what: string };
/**
 * What the system knows about one teacher's week. `sure` is on the timetable. `maybe` is read from past registers or
 * a typed note. `unknown` are running classes with no time at all: with any of these, nobody may call the teacher free.
 */
export type TeacherWeek = { id: string; name: string; sure: Taught[]; maybe: Taught[]; unknown: string[] };

/** Teaching at a school and then online from home needs time between. */
export const TRAVEL_MINUTES = 30;
export const withTravel = <T extends { start: string; end: string }>(b: T): T => ({ ...b, start: toTime(Math.max(0, toMinutes(b.start) - TRAVEL_MINUTES)), end: toTime(Math.min(1439, toMinutes(b.end) + TRAVEL_MINUTES)) });

/** The hours the office wants, against one teacher's week. */
export function matchWeek(week: TeacherWeek, hours: readonly LessonTime[], minutes: number): { free: LessonTime[]; taken: Array<LessonTime & { what: string }>; check: Array<LessonTime & { what: string }> } {
  const on = (list: readonly Taught[], t: LessonTime) => list.find((b) => overlaps(t, minutes, { teacher: week.id, ...b }))?.what;
  const out: ReturnType<typeof matchWeek> = { free: [], taken: [], check: [] };
  for (const t of hours) {
    const sure = on(week.sure, t);
    const maybe = sure ? undefined : on(week.maybe, t);
    if (sure) out.taken.push({ ...t, what: sure });
    else if (maybe) out.check.push({ ...t, what: maybe });
    else out.free.push(t);
  }
  return out;
}

/** Who suits best: the most free hours, and among equals the one whose week is fully known. */
export const bestFirst = (weeks: readonly TeacherWeek[], hours: readonly LessonTime[], minutes: number) => [...weeks].sort((a, b) =>
  matchWeek(b, hours, minutes).free.length - matchWeek(a, hours, minutes).free.length || a.unknown.length - b.unknown.length || a.name.localeCompare(b.name));

/** The first and last lesson day. `after` is the last day already paid for, when a family carries on. */
export function lessonDates(times: readonly LessonTime[], months: number, opts: { today?: string; after?: string | null } = {}): { from: string; until: string } {
  let from = addDays(opts.today ?? lagosToday(), DAYS_BEFORE_FIRST);
  if (opts.after && opts.after >= (opts.today ?? lagosToday())) from = addDays(opts.after, 1);
  while (!times.some((t) => t.day === weekday(from))) from = addDays(from, 1);
  if (!months) return { from, until: from };
  let until = addDays(from, months * WEEKS_IN_A_MONTH * 7 - 1);
  while (!times.some((t) => t.day === weekday(until))) until = addDays(until, -1);
  return { from, until };
}

/** The same page at one plan's price, so the rest of the money rules need no second copy. */
export function atPlan<T extends SpecialProgramPage | Pick<SpecialProgramPage, 'online_fee' | 'onsite_fee' | 'deposit_percent' | 'content'>>(page: T, plan: PrivatePlan): T {
  const group: SmallGroup = { ...page.content.group, online_only: true, places: undefined, family_fee: undefined, early_fee: undefined };
  return { ...page, online_fee: plan.fee, deposit_percent: 100, content: { ...page.content, group } };
}

/** What may leave the server: never which teacher works when. */
export function publicPage<T extends { content: SpecialProgramPage['content'] }>(page: T): T {
  return page.content.private ? { ...page, content: { ...page.content, private: { ...page.content.private, teachers: [] } } } : page;
}

export const bookingMarks = (b: Booking) => [`[Lessons: ${b.times.map(key).join(', ')}]`, `[Teacher: ${b.teacher}]`, `[Months: ${b.months}]`, `[From: ${b.from}]`, `[Until: ${b.until}]`];

/**
 * Which booking's class this booking is taught in. Carrying on with the same teacher and times stays in the same class.
 * New times start a class of their own, so the weeks already paid for are left as they are.
 */
export function classOf(own: ReadonlyArray<{ id: string; booking: Booking }>, id: string): string {
  const line = [...own].sort((a, b) => a.booking.from.localeCompare(b.booking.from) || a.id.localeCompare(b.id));
  let at = line.findIndex((b) => b.id === id);
  const same = (a: Booking, b: Booking) => a.teacher === b.teacher && a.times.map(key).join() === b.times.map(key).join();
  while (at > 0 && same(line[at - 1].booking, line[at].booking)) at -= 1;
  return line[at]?.id ?? id;
}

/** Bookings one teacher cannot keep, because two children hold the same time. */
export function clashes(all: ReadonlyArray<{ id: string; booking: Booking }>, minutes: number): Set<string> {
  const hit = new Set<string>();
  all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
    if (a.booking.teacher !== b.booking.teacher || a.booking.until < b.booking.from || b.booking.until < a.booking.from) return;
    const busy = asMeetings(b.booking.times, minutes).map((m) => ({ teacher: b.booking.teacher, day: m.day, start: m.start, end: m.end }));
    if (a.booking.times.some((t) => busy.some((x) => overlaps(t, minutes, x)))) { hit.add(a.id); hit.add(b.id); }
  }));
  return hit;
}

/** Our marks always come last, so the last one is the one we wrote. */
const mark = (notes: string, name: string) => [...notes.matchAll(new RegExp(`\\[${name}:\\s*([^\\]]+)\\]`, 'gi'))].at(-1)?.[1].trim() ?? '';
export function readBooking(notes: string | null | undefined): Booking | null {
  const text = String(notes ?? '');
  const times = mark(text, 'Lessons').split(',').map((t) => t.trim().split(' ')).filter((t) => t.length === 2).map(([day, start]) => ({ day, start })).filter((t) => isDay(t.day) && isTime(t.start));
  const [teacher, from, until] = [mark(text, 'Teacher'), mark(text, 'From'), mark(text, 'Until')];
  return times.length && teacher && /^\d{4}-\d\d-\d\d$/.test(until) ? { times, teacher, from, until, months: mark(text, 'Months') === '0' ? 0 : Number(mark(text, 'Months')) || 1 } : null;
}

/** A typed note must not be able to pass for one of ours. */
export const withoutOurMarks = (text: unknown) =>
  String(text ?? '').replace(/\[(SpecialPage|Programme|Learner|Lessons|Teacher|Months|From|Until|Wants|Waiting list|Family price|Early price|Price for families)\b[^\]]*\]/gi, '').trim();

/** What a booking is, in rows a parent can check at a glance. Used in every message about it, so none is ever half filled. */
export function bookingRows(lessons: PrivateLessons, b: Booking): Array<{ label: string; value: string }> {
  const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
  const teacher = lessons.teachers.find((t) => t.id === b.teacher)?.name;
  return [
    { label: 'Lessons', value: `${sayPlan(b)}, ${timesAWeek(b.times.length)} (${b.times.length * WEEKS_IN_A_MONTH * b.months} lessons)` },
    { label: 'Every week', value: `${sayLessons(b.times, lessons.minutes)}, Nigerian time` },
    { label: 'First lesson', value: day(b.from) },
    { label: 'Last lesson', value: day(b.until) },
    ...(teacher ? [{ label: 'Teacher', value: teacher }] : []),
  ];
}

/** A weekly time in somebody else's clock. Late evening in Nigeria can already be another day elsewhere. */
export function inZone(t: LessonTime, zone: string, on: string = lagosToday()): LessonTime {
  let day = on;
  while (weekday(day) !== t.day) day = addDays(day, 1);
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(`${day}T${t.start}:00+01:00`));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { day: get('weekday'), start: `${get('hour').replace('24', '00')}:${get('minute')}` };
}
