/**
 * The scheme of work families and schools see: what each class learns, week by week.
 * It is read from the class's own published plan, so there is one plan and one truth.
 * Teacher notes, answers and assignments stay with staff.
 */
import { lessonsInWeek, projectPeriodWeek } from '@/lib/academic/week-periods';
import { brandContact } from '@/config/brand';
import { partLabel, partOf } from '@/lib/academic/course-part';
import { calendarHasStarted, currentTermWeek } from '@/lib/academic/delivery-calendar';
import { savedPage, type BookPage } from '@/lib/workbook/book-page';
import { parseTermActivities, type TermActivityKind } from '@/lib/academic/school-programme-standing';

export type SchemeWeekKind = 'lesson' | 'test' | 'exam' | 'project';

export interface SchemeWeek {
  week: number;
  /** Monday-to-Friday style label, such as "1 Sep". Empty when the term has no dates. */
  starts: string;
  topic: string;
  kind: SchemeWeekKind;
  points: string[];
  goals: string[];
  /** What learners do in class. Staff only: it goes in the activity book. */
  task?: string;
  /** The lesson's own activity page, when one was written. Staff only: it has the answers. */
  page?: BookPage;
  taught: boolean;
  /** The first day of the week, as a date. Null when the term has no dates. */
  startsOn: string | null;
  /** Passed on to next term; it is taught there instead. */
  carried: boolean;
  /** This class's topic was changed from the main curriculum. */
  edited: boolean;
}

/** A school test, examination or break the office has put on the calendar. */
export interface SchemeDate {
  kind: TermActivityKind;
  label: string;
  start: string;
  end: string;
  /** Such as "12 Oct to 16 Oct". */
  when: string;
  covers: string[];
}

/** A topic last term did not finish, taught first this term. */
export interface CarriedTopic {
  planId: string;
  week: number;
  topic: string;
  from: string;
  taught: boolean;
  page?: BookPage;
}

export interface TermScheme {
  id: string;
  classId: string;
  className: string;
  schoolName: string;
  courseTitle: string;
  termLabel: string;
  /** The part of the course this class is on. A holiday programme has none. */
  part?: number;
  /** This week's number; null before the term starts and after the last week. */
  currentWeek: number | null;
  state: 'not_started' | 'running' | 'finished' | 'undated';
  weeks: SchemeWeek[];
  /** Weeks of the term still to come, this one included. Null when the term has no end date. */
  weeksLeft?: number | null;
  dates?: SchemeDate[];
  carriedIn?: CarriedTopic[];
  /** Last term's topics nobody marked as taught or passed on. */
  unsettled?: { topics: number; from: string } | null;
}

export const WEEK_KIND_LABELS: Record<SchemeWeekKind, string> = {
  lesson: 'Lesson', test: 'Test', exam: 'Examination', project: 'Project',
};

const text = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
const list = (value: unknown): string[] =>
  (Array.isArray(value) ? value : typeof value === 'string' ? value.split(/\n|;/) : [])
    .map((item) => text(item).replace(/^[-•*]\s*/, '')).filter(Boolean);

/** The curriculum's own label wins. Newer editions leave it out, so the topic's words decide. */
export function weekKind(row: Record<string, unknown>, topic: string): SchemeWeekKind {
  const type = text(row.type || row.syllabus_week_type).toLowerCase();
  if (/exam/.test(type)) return 'exam';
  if (/assess|test/.test(type)) return 'test';
  if (/project/.test(type)) return 'project';
  if (/\bend[- ]of[- ]term\b|\bexam(ination)?\b/i.test(topic)) return 'exam';
  // Trying out a friend's project is a lesson, not a test they sit.
  if (/^test (a|your|our|each|and|with)\b/i.test(topic)) return 'lesson';
  if (/^(first|second|third|mid-?term)\s+(assessment|test)\b|^(assessment|test)\b|\bcheckpoint\b/i.test(topic)) return 'test';
  return /\bproject\b/i.test(topic) ? 'project' : 'lesson';
}

/** "Students will use loops" reads better to a parent as "Use loops". */
function plainGoal(goal: string): string {
  const short = goal.replace(/^(the\s+)?(students?|learners?|pupils?)\s+(will|should|can)\s+(be able to\s+)?/i, '');
  return short ? short[0].toUpperCase() + short.slice(1) : goal;
}

/** The class task in a few sentences, never cut in the middle of one unless it is a single long one. */
function taskOf(row: Record<string, unknown>): string {
  const lesson = row.lesson_plan as { classwork?: unknown; student_activities?: unknown } | null | undefined;
  const classwork = lesson?.classwork as { instructions?: unknown } | string | null | undefined;
  const asked = text(typeof classwork === 'string' ? classwork : classwork?.instructions);
  const steps = list(lesson?.student_activities);
  // Two or three learner steps say what to do. A longer list is the running order of the whole lesson.
  const full = asked && steps.length > 3 ? asked : steps.slice(0, 3).map((step) => (/[?!]$/.test(step) ? step : step.replace(/[.;]?$/, '.'))).join(' ') || asked;
  if (full.length <= 280) return full;
  const start = full.slice(0, 280);
  const end = Math.max(start.lastIndexOf('. '), start.lastIndexOf('! '), start.lastIndexOf('? '));
  return end > 80 ? start.slice(0, end + 1) : `${start.slice(0, start.lastIndexOf(' '))}…`;
}

export const shortDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const sameTopic = (a: unknown, b: unknown) => text(a).toLowerCase() === text(b).toLowerCase();
const coverage = (row: Record<string, unknown> | undefined) =>
  list(row?.subtopics).concat(list(row?.subtopics).length ? [] : list((row?.assessment_plan as { coverage?: unknown } | null)?.coverage));

/** Which weeks this class passed on to next term. */
export function carriedWeeks(planData: unknown): number[] {
  const saved = (planData as { carried_weeks?: unknown } | null)?.carried_weeks;
  return Array.isArray(saved) ? [...new Set(saved.map(Number).filter((week) => Number.isInteger(week) && week > 0))] : [];
}

/** `released` is the curriculum edition the plan came from; it fills in points an older plan lost. */
export function schemeWeeks(planData: unknown, termStart: string | null, taughtWeeks: readonly number[] = [], released: readonly unknown[] = []): SchemeWeek[] {
  const rows = (planData as { weeks?: unknown } | null)?.weeks;
  if (!Array.isArray(rows)) return [];
  const taught = new Set(taughtWeeks.map(Number));
  const carried = new Set(carriedWeeks(planData));
  const byWeek = new Map<number, SchemeWeek>();
  rows.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object') return;
    const row = raw as Record<string, unknown>;
    const week = Number(row.week ?? row.week_number) || index + 1;
    const topic = text(row.topic) || text(row.title);
    if (!topic) return;
    const own = coverage(row);
    const points = own.length ? own : coverage(released.find((item) =>
      sameTopic((item as Record<string, unknown> | null)?.topic, topic)) as Record<string, unknown> | undefined);
    const goals = list((row.lesson_plan as { objectives?: unknown } | null)?.objectives ?? row.objectives).map(plainGoal);
    const same = byWeek.get(week);
    if (same) {
      // Two sessions in one week are one line on the scheme.
      if (!same.topic.includes(topic)) same.topic += ` / ${topic}`;
      same.points = [...new Set([...same.points, ...points])];
      same.goals = [...new Set([...same.goals, ...goals])];
      same.task ||= taskOf(row);
      same.page ??= savedPage(row);
      return;
    }
    // A plan made before its page was written takes the page from the released course.
    const page = savedPage(row) ?? savedPage(released.find((item) => sameTopic((item as Record<string, unknown> | null)?.topic, topic)));
    let startsOn: string | null = null;
    const day = termStart?.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (day) {
      startsOn = new Date(Date.UTC(+day[1], +day[2] - 1, +day[3] + (week - 1) * 7)).toISOString().slice(0, 10);
    }
    byWeek.set(week, {
      week, starts: startsOn ? shortDay(startsOn) : '', startsOn, topic, kind: weekKind(row, topic), points, goals, task: taskOf(row), ...(page && { page }),
      taught: taught.has(week), carried: carried.has(week), edited: row.is_customized === true,
    });
  });
  const weeks = [...byWeek.values()].sort((a, b) => a.week - b.week);
  // A test with nothing written under it still tells families what it is about.
  let since: string[] = [];
  const all: string[] = [];
  for (const week of weeks) {
    if (week.kind === 'lesson' || week.kind === 'project') {
      if (!week.carried) { since.push(week.topic); all.push(week.topic); }
      continue;
    }
    if (!week.points.length) week.points = [...(week.kind === 'exam' ? all : since)];
    since = [];
  }
  return weeks;
}

const TESTS: TermActivityKind[] = ['first_test', 'second_test', 'examination'];

/** School tests and breaks set by the office, each with the lessons it covers. */
export function schemeDates(planData: unknown, weeks: readonly SchemeWeek[]): SchemeDate[] {
  const saved = parseTermActivities((planData as { term_activities?: unknown } | null)?.term_activities)
    .sort((a, b) => a.start.localeCompare(b.start));
  let from = '';
  return saved.map((row) => {
    const test = TESTS.includes(row.kind);
    const after = row.kind === 'examination' ? '' : from;
    const covers = test
      ? weeks.filter((week) => !week.carried && (week.kind === 'lesson' || week.kind === 'project')
        && week.startsOn && week.startsOn < row.start && week.startsOn >= after).map((week) => week.topic)
      : [];
    if (test) from = row.start;
    return { ...row, when: row.end === row.start ? shortDay(row.start) : `${shortDay(row.start)} to ${shortDay(row.end)}`, covers };
  });
}

export type SchemeRow = { week: SchemeWeek; date?: undefined } | { date: SchemeDate; week?: undefined };

/** Weeks and school dates in the order they happen. */
export function schemeRows(scheme: Pick<TermScheme, 'weeks' | 'dates'>): SchemeRow[] {
  const waiting = [...(scheme.dates ?? [])];
  const rows: SchemeRow[] = [];
  for (const week of scheme.weeks) {
    while (week.startsOn && waiting.length && waiting[0].start < week.startsOn) rows.push({ date: waiting.shift()! });
    rows.push({ week });
  }
  return [...rows, ...waiting.map((date) => ({ date }))];
}

/** "6 lessons, 2 tests and 1 examination. 3 of 8 weeks taught." */
export function schemeSummary(weeks: readonly SchemeWeek[]): string {
  const here = weeks.filter((week) => !week.carried);
  const count = (kind: SchemeWeekKind, word: string, many = `${word}s`) => {
    const n = here.filter((week) => week.kind === kind).length;
    return n ? `${n} ${n === 1 ? word : many}` : '';
  };
  const parts = [count('lesson', 'lesson'), count('project', 'project'), count('test', 'test'), count('exam', 'examination')].filter(Boolean);
  const words = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? '';
  return `${words}. ${here.filter((week) => week.taught).length} of ${here.length} weeks marked as taught.`;
}

type Edition = { id: string; terms: readonly unknown[] } | null | undefined;

/** The topics an edition holds for one part of the course. */
export function editionWeeks(content: unknown, part: number): Record<string, unknown>[] {
  const terms = (content as { terms?: unknown } | null)?.terms;
  const found = Array.isArray(terms) ? terms.find((row) => partOf(row?.year, row?.term) === part) : null;
  return Array.isArray(found?.weeks) ? found.weeks : [];
}

function topicsThatDiffer(mine: readonly unknown[], theirs: readonly unknown[]): number {
  const topic = (row: unknown) => (row as Record<string, unknown> | null)?.topic;
  const longest = Math.max(mine.length, theirs.length);
  let different = 0;
  for (let i = 0; i < longest; i += 1) if (!sameTopic(topic(mine[i]), topic(theirs[i]))) different += 1;
  return different;
}

/**
 * What staff should know about this scheme and the main curriculum. It only reports:
 * the office decides when a curriculum is released, and a class keeps the edition it began with.
 */
export function schemeNotes(input: {
  /** The part of the course this class is on. 0 for a programme with no parts. */
  part: number;
  weeks: readonly SchemeWeek[];
  planReleaseId: string | null;
  planTopics: readonly unknown[];
  adopted?: Edition;
  main?: unknown;
  forOffice: boolean;
}): string[] {
  const notes: string[] = [];
  const edited = input.weeks.filter((week) => week.edited).map((week) => week.week);
  if (edited.length) notes.push(`Changed for this class only: week ${edited.join(', ')}.`);
  const adopted = input.adopted ? editionWeeks({ terms: input.adopted.terms }, input.part) : [];
  if (input.adopted && input.adopted.id !== input.planReleaseId && adopted.length) {
    const n = topicsThatDiffer(input.planTopics, adopted);
    if (n) notes.push(`This class is still on the edition it started the term with. The one your school uses now has ${adopted.length} weeks, and ${n} ${n === 1 ? 'topic is' : 'topics are'} different. It moves to that one when its next term’s plan is made.`);
  }
  if (input.forOffice && input.adopted && input.part) {
    const next = input.part + 1;
    if (input.part % 3 && !editionWeeks({ terms: input.adopted.terms }, next).length) {
      notes.push(`The released course has no ${partLabel(next)}. Release it in the curriculum builder before next term, or this class will have no topics.`);
    }
    const main = editionWeeks(input.main, input.part);
    const n = adopted.length && main.length ? topicsThatDiffer(adopted, main) : 0;
    if (n) notes.push(`The main curriculum has ${n} ${n === 1 ? 'topic' : 'topics'} for this part that ${n === 1 ? 'is' : 'are'} not released yet. Classes do not see ${n === 1 ? 'it' : 'them'} until you release it.`);
  }
  return notes;
}

/** Weeks already gone by with nothing recorded: what a teacher is asked to confirm in one go. */
export function weeksToConfirm(scheme: Pick<TermScheme, 'weeks' | 'currentWeek' | 'state'>): number[] {
  if (scheme.state !== 'running' && scheme.state !== 'finished') return [];
  const before = scheme.state === 'finished' ? Infinity : scheme.currentWeek ?? 0;
  return scheme.weeks.filter((item) => item.week < before && !item.taught && !item.carried).map((item) => item.week);
}

/**
 * none        the class has no topics at all
 * silent      weeks have gone by and nothing was ever recorded
 * unfinished  the term is over with topics neither taught nor passed on
 * gaps        a topic was jumped over: a later one is taught, this one is not
 * behind      more than one week has gone by unrecorded
 * tight       more topics are left than weeks to teach them in
 * unsettled   this term is fine, but last term left topics nobody decided on
 */
export type CoverageLevel = 'none' | 'silent' | 'unfinished' | 'gaps' | 'behind' | 'tight' | 'unsettled' | 'ok' | 'waiting' | 'done';
export interface SchemeCoverage {
  level: CoverageLevel;
  /** What to tell a teacher or the office, in one plain line. */
  words: string;
  /** The earliest topic not covered yet, last term's first. */
  next: { week: number; topic: string; from?: string } | null;
  /** Topics of this term, by week, that are neither taught nor passed on. Test weeks are not topics. */
  open: number[];
  skipped: number[];
}

export const NEEDS_ATTENTION: readonly CoverageLevel[] = ['none', 'silent', 'unfinished', 'gaps', 'behind', 'tight', 'unsettled'];
const weekList = (weeks: readonly number[]) => (weeks.length === 1 ? `week ${weeks[0]}` : `weeks ${weeks.slice(0, -1).join(', ')} and ${weeks.at(-1)}`);
const topics = (n: number) => `${n} ${n === 1 ? 'topic' : 'topics'}`;

const isTopic = (week: SchemeWeek) => week.kind === 'lesson' || week.kind === 'project';

/** A week is taught when every lesson it has was taught, not just the first. */
export function taughtWeeks(rows: readonly { week_number: number; session_number?: number | null }[], plan: { plan_data?: unknown; sessions_per_week?: unknown }): number[] {
  const each = lessonsInWeek(plan.plan_data, plan.sessions_per_week);
  const held = new Map<number, Set<number>>();
  for (const row of rows) held.set(row.week_number, (held.get(row.week_number) ?? new Set()).add(Number(row.session_number) || 1));
  // A second period is project time: it does not make a week taught by itself.
  return [...held].filter(([, lessons]) => [...lessons].filter((n) => n <= each).length >= each).map(([week]) => week);
}

/** What last term's plan leaves for this one: topics passed on, and topics nobody decided about. */
export function fromLastTerm(plans: readonly { id: string; planData: unknown; taught: readonly number[] }[], from: string): Pick<TermScheme, 'carriedIn' | 'unsettled'> {
  const all = plans.flatMap((plan) => schemeWeeks(plan.planData, null, plan.taught).map((week) => ({ ...week, planId: plan.id })));
  const undecided = all.filter((week) => isTopic(week) && !week.taught && !week.carried).length;
  return {
    carriedIn: all.filter((week) => week.carried).map((week) => ({ planId: week.planId, week: week.week, topic: week.topic, from, taught: week.taught, ...(week.page && { page: week.page }) })),
    unsettled: undecided ? { topics: undecided, from } : null,
  };
}

/** Whether everything on the scheme will be covered, and what to teach next so that nothing is missed. */
export function schemeCoverage(scheme: Pick<TermScheme, 'weeks' | 'currentWeek' | 'state' | 'weeksLeft' | 'carriedIn' | 'unsettled'>): SchemeCoverage {
  const openWeeks = scheme.weeks.filter((week) => isTopic(week) && !week.taught && !week.carried);
  const open = openWeeks.map((week) => week.week);
  const lastTaught = Math.max(0, ...scheme.weeks.filter((week) => week.taught).map((week) => week.week));
  const skipped = open.filter((week) => week < lastTaught);
  const owed = (scheme.carriedIn ?? []).filter((item) => !item.taught);
  const next = owed.length ? { week: owed[0].week, topic: owed[0].topic, from: owed[0].from }
    : openWeeks.length ? { week: openWeeks[0].week, topic: openWeeks[0].topic } : null;
  const left = open.length + owed.length;
  const passed = weeksToConfirm(scheme).filter((week) => open.includes(week));
  // Tests still to come take up weeks of their own.
  const tests = scheme.weeks.filter((week) => !isTopic(week) && !week.taught && !week.carried && week.week >= (scheme.currentWeek ?? Infinity)).length;
const say = (level: CoverageLevel, words: string): SchemeCoverage => ({ level, words, next, open, skipped });

  if (!scheme.weeks.length) return say('none', 'No topics yet.');
  const settled = (level: CoverageLevel, words: string) => (scheme.unsettled
    ? say('unsettled', `${topics(scheme.unsettled.topics)} from ${scheme.unsettled.from} neither marked as taught nor moved.`) : say(level, words));
  if (!left) return settled('done', 'Every topic is covered.');
  if (scheme.state === 'not_started') return settled('waiting', 'The term has not started.');
  const over = scheme.weeksLeft === 0 || (scheme.weeksLeft == null && scheme.state === 'finished');
  if (!lastTaught && (passed.length > 0 || over)) return say('silent', 'Nothing has been marked as taught.');
  if (over) return say('unfinished', `${topics(left)} not covered this term.`);
  if (skipped.length) return say('gaps', `Skipped ${weekList(skipped)}.`);
  if (passed.length > 1) return say('behind', `${weekList(passed).replace(/^w/, 'W')} not marked as taught.`);
  if (scheme.weeksLeft != null && left + tests > scheme.weeksLeft) {
    return say('tight', `Not enough weeks: ${topics(left)} left, ${Math.max(0, scheme.weeksLeft - tests)} teaching ${scheme.weeksLeft - tests === 1 ? 'week' : 'weeks'}.`);
  }
  return settled('ok', 'On track.');
}

/** Weeks from today, or from the first day if that is later, to the end of the term. */
export function weeksLeftInTerm(start: string | null, end: string | null, now = new Date()): number | null {
  if (!end) return null;
  const day = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  const today = Math.floor(now.getTime() / 86400000) * 86400000;
  const from = start ? Math.max(today, day(start)) : today;
  return Math.max(0, Math.ceil((day(end) + 86400000 - from) / (7 * 86400000)));
}

/** How far a class has gone through its topics. Every progress bar in the app is drawn from this. */
export interface PlanProgress {
  taught: number;
  /** Weeks this class is to be taught. Weeks passed on to next term are not counted. */
  total: number;
  percent: number;
  lastTopic: string | null;
  nextTopic: string | null;
  /** Weeks already gone by with nothing recorded. */
  confirm: number[];
  /** Lessons in each week. */
  sessions: number;
}

export function planProgress(scheme: Pick<TermScheme, 'weeks' | 'currentWeek' | 'state'>, sessions: unknown): PlanProgress {
  const here = scheme.weeks.filter((week) => !week.carried);
  const taught = here.filter((week) => week.taught);
  return {
    taught: taught.length,
    total: here.length,
    percent: here.length ? Math.round((taught.length / here.length) * 100) : 0,
    lastTopic: taught.at(-1)?.topic ?? null,
    nextTopic: here.find((week) => !week.taught)?.topic ?? null,
    confirm: weeksToConfirm(scheme),
    sessions: Math.max(1, Number(sessions) || 1),
  };
}

/** What a report says was finished and what comes next: only weeks really taught, and never a test or exam week. */
export function reportTopics(weeks: ReadonlyArray<Pick<SchemeWeek, 'kind' | 'topic' | 'taught'>>): { finished: string; next: string; taught: string[] } | null {
  const topics = weeks.filter((week) => week.topic && (week.kind === 'lesson' || week.kind === 'project'));
  const taught = topics.filter((week) => week.taught).map((week) => String(week.topic));
  const finished = taught.at(-1);
  return finished ? { finished, next: topics.find((week) => !week.taught)?.topic ?? '', taught } : null;
}

/** One class in the office's list of who needs attention. */
export interface CoverageRow {
  /** The class plan. Null when the class has none. */
  id: string | null;
  classId: string;
  className: string;
  courseTitle: string;
  schoolId: string;
  schoolName: string;
  teacher: string;
  teacherId?: string | null;
  coverage: SchemeCoverage;
  progress?: PlanProgress;
}
/** A course whose released curriculum stops before the next term, and how many classes that holds up. */
export interface NextTermGap {
  courseId: string; courseTitle: string; classes: number;
  /** Topics are released, but this many on the curriculum page are newer. Without it, nothing is released at all. */
  newer?: number;
}

/** Courses with nothing released for the part each class does next, worst first. A finished course is not a gap. */
export function nextTermGaps(classes: readonly { courseId: string; courseTitle: string; terms: unknown; nextPart: number; main?: unknown }[]): NextTermGap[] {
  const gaps = new Map<string, NextTermGap>();
  for (const row of classes) {
    if (row.nextPart % 3 === 1) continue;
    const released = editionWeeks({ terms: row.terms }, row.nextPart);
    const written = editionWeeks(row.main, row.nextPart);
    const newer = released.length && written.length ? topicsThatDiffer(released, written) : 0;
    if (released.length && !newer) continue;
    const key = `${row.courseId}:${released.length ? 'newer' : 'none'}`;
    const gap = gaps.get(key) ?? { courseId: row.courseId, courseTitle: row.courseTitle, classes: 0, ...(newer && { newer }) };
    gap.classes += 1;
    gaps.set(key, gap);
  }
  return [...gaps.values()].sort((a, b) => Number(!!a.newer) - Number(!!b.newer) || b.classes - a.classes);
}

/** One lesson that was recorded as held. */
export interface HeldLesson { week: number; session: number; classSessionId?: string | null }

/**
 * What to offer a teacher who has just taken the register: the earliest topic still open, and
 * which of its lessons this is. A register already answered gives its own week back.
 */
export function lessonToRecord(
  scheme: Pick<TermScheme, 'weeks' | 'carriedIn'>, held: readonly HeldLesson[], sessions: number, classSessionId: string, periods = 1,
): { recorded: HeldLesson | null; week: number | null; session: number; project: boolean } {
  const recorded = held.find((row) => row.classSessionId === classSessionId) ?? null;
  const projectWeek = sessions === 1 ? projectPeriodWeek(scheme.weeks, held, periods) : null;
  if (projectWeek !== null) return { recorded, week: projectWeek, session: nextLesson(held, projectWeek, periods), project: true };
  const week = scheme.weeks.find((row) => !row.taught && !row.carried)?.week ?? null;
  return { recorded, week, session: week === null ? 1 : nextLesson(held, week, sessions), project: false };
}

/** The first lesson of a week that has not been held yet. */
export function nextLesson(held: readonly HeldLesson[], week: number, sessions: number): number {
  const done = new Set(held.filter((row) => row.week === week).map((row) => row.session));
  for (let lesson = 1; lesson <= Math.max(1, sessions); lesson += 1) if (!done.has(lesson)) return lesson;
  return 1;
}

const ORDER: CoverageLevel[] = [...NEEDS_ATTENTION, 'ok', 'waiting', 'done'];
export const byNeed = (a: CoverageRow, b: CoverageRow) => ORDER.indexOf(a.coverage.level) - ORDER.indexOf(b.coverage.level)
  || a.schoolName.localeCompare(b.schoolName) || a.className.localeCompare(b.className, 'en', { numeric: true });

export function schemePosition(weeks: readonly SchemeWeek[], termStart: string | null, now = new Date()): Pick<TermScheme, 'currentWeek' | 'state'> {
  if (!termStart) return { currentWeek: null, state: 'undated' };
  if (!calendarHasStarted(termStart, now)) return { currentWeek: null, state: 'not_started' };
  const week = currentTermWeek(termStart, now);
  return week > (weeks.at(-1)?.week ?? 0) ? { currentWeek: null, state: 'finished' } : { currentWeek: week, state: 'running' };
}

const esc = (value: unknown) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** One class per sheet. A week is never split across two sheets. */
export function schemeHtml(schemes: readonly TermScheme[], assetBase = ''): string {
  const sheets = schemes.map((scheme) => `<section>
<header><img src="${esc(assetBase)}/logo.png" alt=""/><div class="who"><b>${esc(scheme.schoolName || brandContact.displayName)}</b><span>In partnership with ${esc(brandContact.displayName)}</span></div>
<div class="term">${esc(scheme.termLabel)}</div></header>
<h1>Scheme of Work</h1><p class="class"><b>${esc(scheme.className)}</b> · ${esc(scheme.courseTitle)}</p>
${scheme.carriedIn?.length ? `<p class="class"><b>First, from ${esc(scheme.carriedIn[0].from)}:</b> ${esc(scheme.carriedIn.map((item) => item.topic).join('; '))}</p>` : ''}
<table><thead><tr><th class="w">Week</th><th>Topic</th><th>What we will cover</th></tr></thead><tbody>
${schemeRows(scheme).map(({ week, date }) => date ? `<tr class="date"><td class="w"><span>${esc(date.when)}</span></td>
<td class="t"><b>${esc(date.label)}</b></td><td>${date.covers.length ? `<ul>${date.covers.map((topic) => `<li>${esc(topic)}</li>`).join('')}</ul>` : ''}</td></tr>` : `<tr class="${week.kind}"><td class="w"><b>${week.week}</b>${week.starts ? `<span>${esc(week.starts)}</span>` : ''}</td>
<td class="t"><b>${esc(week.topic)}</b>${week.kind === 'lesson' ? '' : `<span class="k">${WEEK_KIND_LABELS[week.kind]}</span>`}${week.carried ? '<span class="k">Moves to next term</span>' : ''}</td>
<td>${week.points.length ? `<ul>${week.points.map((point) => `<li>${esc(point)}</li>`).join('')}</ul>` : ''}</td></tr>`).join('\n')}
</tbody></table>
<footer>${esc(brandContact.displayName)} · ${esc(brandContact.phoneShort)} · ${esc(brandContact.web)}</footer></section>`).join('\n');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>Scheme of Work</title><style>
*{box-sizing:border-box;margin:0;padding:0}@page{size:A4 portrait;margin:12mm}
body{font-family:'Segoe UI',Arial,sans-serif;font-size:10pt;line-height:1.4;color:#111827;background:#fff}
section+section{break-before:page}
header{display:flex;align-items:center;gap:12px;border-bottom:2px solid #111827;padding-bottom:8px}
header img{width:44px;height:44px;object-fit:contain}.who{flex:1}.who b{display:block;font-size:13pt;line-height:1.2}.who span{color:#374151}
.term{font-weight:700;text-align:right}
h1{font-size:17pt;margin-top:10px;line-height:1.2}.class{margin-bottom:10px}
table{width:100%;border-collapse:collapse}thead{display:table-header-group}tr{break-inside:avoid}
th,td{border:1px solid #6b7280;padding:5px 7px;text-align:left;vertical-align:top}th{font-weight:700;border-bottom-width:2px}
.w{width:17mm;text-align:center}.w b{font-size:12pt;display:block}.w span{font-size:8.5pt;color:#374151}.t{width:62mm}
.k{display:table;margin-top:3px;border:1px solid #111827;padding:0 5px;font-size:8.5pt;font-weight:700}
.date td{border-top-width:2px;border-bottom-width:2px}ul{padding-left:14px}footer{margin-top:8px;font-size:8.5pt;color:#374151}
</style></head><body>${sheets}</body></html>`;
}

/** A short message version for WhatsApp. */
export function schemeMessage(scheme: TermScheme): string {
  return [
    `*Scheme of Work: ${scheme.termLabel}*`, `${scheme.className} · ${scheme.courseTitle}`, '',
    ...(scheme.carriedIn ?? []).map((item) => `From ${item.from}: ${item.topic}`),
    ...schemeRows(scheme).map(({ week, date }) => (date ? `${date.when}: ${date.label}`
      : `Week ${week.week}${week.starts ? ` (from ${week.starts})` : ''}: ${week.topic}${week.kind === 'lesson' ? '' : ` [${WEEK_KIND_LABELS[week.kind]}]`}${week.carried ? ' [moves to next term]' : ''}`)),
  ].join('\n');
}
