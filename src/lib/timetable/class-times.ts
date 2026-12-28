/**
 * When a class meets. The class owns its lesson times: the timetable, today's lessons, the registers and the
 * class page all read the same rows, so nobody writes them twice.
 */
export const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export type Meeting = { day: string; start: string; end: string; room?: string | null };
export type ClassTimes = {
  classId: string; name: string; schoolId: string | null; school: string | null; teacherId: string | null; teacher: string | null;
  /** The term this class is in now. Lessons are only on inside it. */
  termStart: string | null; termEnd: string | null;
  meetings: Meeting[];
  /** What the system already knows when no time is saved. Shown to be checked, never used as fact. */
  guess: { meetings: Meeting[]; from: 'registers' | 'note' } | null;
};

const minutes = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
export const hhmm = (value: string | null | undefined) => (/^\d{2}:\d{2}/.test(value ?? '') ? value!.slice(0, 5) : '');
export const dayRank = (day: string) => (WEEK as readonly string[]).indexOf(day);
export const inOrder = (a: Meeting, b: Meeting) => dayRank(a.day) - dayRank(b.day) || a.start.localeCompare(b.start);

export function sayTime(time: string): string {
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`;
}
const list = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

/** "Wednesday and Friday, 2:00pm to 4:00pm" */
export function sayMeetings(meetings: readonly Meeting[]): string {
  const groups = new Map<string, string[]>();
  for (const m of [...meetings].sort(inOrder)) {
    const time = m.start && m.end ? `${sayTime(m.start)} to ${sayTime(m.end)}` : m.start ? sayTime(m.start) : '';
    groups.set(time, [...(groups.get(time) ?? []), m.day]);
  }
  return [...groups].map(([time, days]) => [list(days), time].filter(Boolean).join(', ')).join('; ');
}

/** What is wrong with these times, in words, or null when they can be saved. */
export function meetingsProblem(meetings: readonly Meeting[]): string | null {
  const seen = new Set<string>();
  for (const m of meetings) {
    if (dayRank(m.day) < 0) return 'Choose a day.';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(m.start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(m.end)) return 'Choose the start and end time.';
    if (minutes(m.end) <= minutes(m.start)) return 'The lesson must end after it starts.';
    if (seen.has(`${m.day}${m.start}`)) return `There are two lessons on ${m.day} at the same time.`;
    seen.add(`${m.day}${m.start}`);
  }
  return meetings.length > 14 ? 'That is too many lessons for one week.' : null;
}

const DAY_WORD = /\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b/gi;

/** Reads what a teacher typed as a note: "Wed/Fri 2pm - 4pm", "Every Thursdays". A missing time stays missing. */
export function readNote(note: string | null | undefined): Meeting[] {
  const text = (note ?? '').replace(/(\d)\s*[:.]\s*(\d{2})/g, '$1:$2');
  const days = [...new Set([...text.matchAll(DAY_WORD)].map((m) => WEEK.find((d) => d.toLowerCase().startsWith(m[1].toLowerCase()))!))];
  const times = [...text.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/gi)].flatMap((m) => {
    let h = Number(m[1]);
    if (h < 1 || h > 23 || (!m[2] && !m[3])) return [];
    const half = m[3]?.toLowerCase();
    // School hours: without am or pm, 1 to 6 is the afternoon.
    if (half === 'pm' ? h < 12 : !half && h <= 6) h += 12;
    if (half === 'am' && h === 12) h = 0;
    return [`${String(h).padStart(2, '0')}:${m[2] ?? '00'}`];
  });
  const [start = '', end = ''] = times;
  return days.map((day) => ({ day, start, end: end > start ? end : '' }));
}

const most = <T,>(values: T[]): T | undefined => {
  const n = new Map<T, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
};

/** The days a class really met. A day counts after three registers and when it is not a rare exception. */
export function readRegisters(rows: ReadonlyArray<{ session_date: string; start_time: string | null; end_time: string | null }>): Meeting[] {
  const days = new Map<string, typeof rows[number][]>();
  for (const row of rows) {
    const day = WEEK[(new Date(`${row.session_date.slice(0, 10)}T12:00:00Z`).getUTCDay() + 6) % 7];
    days.set(day, [...(days.get(day) ?? []), row]);
  }
  const top = Math.max(0, ...[...days.values()].map((r) => r.length));
  return [...days].filter(([, r]) => r.length >= 3 && r.length * 3 >= top).map(([day, r]) => {
    const [start, end] = (most(r.filter((x) => hhmm(x.start_time)).map((x) => `${hhmm(x.start_time)}|${hhmm(x.end_time)}`)) ?? '|').split('|');
    return { day, start, end };
  }).sort(inOrder);
}

export type Clash = { other: string; school: string | null; day: string; start: string; end: string; sameSchool: boolean };
/** Lessons of the same teacher at the same time. In one school the classes may be taught together; in two schools it cannot be right. */
export function clashesFor(target: Pick<ClassTimes, 'classId' | 'teacherId' | 'schoolId'>, meetings: readonly Meeting[], all: readonly ClassTimes[]): Clash[] {
  if (!target.teacherId) return [];
  return all.filter((c) => c.classId !== target.classId && c.teacherId === target.teacherId).flatMap((c) => c.meetings
    .filter((m) => meetings.some((n) => n.day === m.day && n.start && n.end && minutes(n.start) < minutes(m.end) && minutes(m.start) < minutes(n.end)))
    .map((m) => ({ other: c.name, school: c.school, day: m.day, start: m.start, end: m.end, sameSchool: c.schoolId === target.schoolId })));
}

/** Is there a lesson on this date? Not in the holidays. */
export function onThatDay(times: ClassTimes, date: string): Meeting[] {
  if (!times.termStart || !times.termEnd || date < times.termStart || date > times.termEnd) return [];
  const day = WEEK[(new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7];
  return times.meetings.filter((m) => m.day === day).sort(inOrder);
}

/** "Young Innov · Basic 4-6" from "Regila · Young Innov · Basic 4-6", where the school is already shown. */
export const shortClass = (name: string) => name.split(' · ').slice(1).join(' · ') || name;
