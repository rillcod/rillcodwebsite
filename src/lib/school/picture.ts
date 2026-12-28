import type { ScoreComponents } from '@/lib/grading';

/** What a school owner is shown about the school, worked out only from published results. */
export type PublishedResult = { student_id: string | null; report_term: string | null; report_period: string | null; overall_score: number | string | null };
export type TermPoint = { key: string; label: string; learners: number; average: number };

const TERMS = ['first', 'second', 'third'];
export const termKey = (r: Pick<PublishedResult, 'report_term' | 'report_period'>) => {
  const year = String(r.report_period ?? '').match(/\d{4}/)?.[0];
  const term = TERMS.findIndex((t) => String(r.report_term ?? '').toLowerCase().includes(t));
  return year && term >= 0 ? `${year}-${term + 1}` : '';
};
const mean = (all: number[]) => all.reduce((a, b) => a + b, 0) / all.length;

/** One score for each learner in each term, so a learner on two courses counts once. */
export function byTerm(results: readonly PublishedResult[]): Map<string, { label: string; scores: Map<string, number> }> {
  const all = new Map<string, { label: string; marks: Map<string, number[]> }>();
  for (const r of results) {
    const key = termKey(r);
    const score = r.overall_score == null || r.overall_score === '' ? NaN : Number(r.overall_score);
    if (!key || !r.student_id || !Number.isFinite(score)) continue;
    const term = all.get(key) ?? { label: `${String(r.report_term).trim()} ${String(r.report_period).trim()}`, marks: new Map() };
    term.marks.set(r.student_id, [...(term.marks.get(r.student_id) ?? []), score]);
    all.set(key, term);
  }
  return new Map([...all].sort(([a], [b]) => a.localeCompare(b)).map(([key, t]) => [key, { label: t.label, scores: new Map([...t.marks].map(([id, m]) => [id, mean(m)])) }]));
}

export function termHistory(results: readonly PublishedResult[], most = 6): TermPoint[] {
  return [...byTerm(results)].map(([key, t]) => ({ key, label: t.label, learners: t.scores.size, average: Math.round(mean([...t.scores.values()])) })).slice(-most);
}

export type Change = { from: string; to: string; learners: number; before: number; after: number; moved: Array<{ id: string; by: number; now: number }> };

/** Last term against the one before, only for learners who have both. Fewer than five says nothing fair. */
export function fairChange(results: readonly PublishedResult[]): Change | null {
  const [before, after] = [...byTerm(results).values()].slice(-2);
  if (!before || !after) return null;
  const both = [...after.scores].filter(([id]) => before.scores.has(id));
  if (both.length < 5) return null;
  return {
    from: before.label, to: after.label, learners: both.length,
    before: Math.round(mean(both.map(([id]) => before.scores.get(id)!))), after: Math.round(mean(both.map(([, s]) => s))),
    moved: both.map(([id, s]) => ({ id, now: Math.round(s), by: Math.round(s) - Math.round(before.scores.get(id)!) })).filter((m) => m.by > 0).sort((a, b) => b.by - a.by),
  };
}

export type BandKey = 'top' | 'good' | 'help' | 'none';
export const BANDS: ReadonlyArray<{ key: BandKey; name: string }> = [
  { key: 'top', name: '75 and above' }, { key: 'good', name: '50 to 74' }, { key: 'help', name: 'Below 50' }, { key: 'none', name: 'No result' },
];
export const bandOf = (score: number | null): BandKey => (score == null ? 'none' : score >= 75 ? 'top' : score >= 50 ? 'good' : 'help');

/** The page in one or two sentences, as you would say it to the owner. */
export function schoolHeadline(input: { learners: number; classes: number; history: readonly TermPoint[]; change: Change | null }): string {
  const { learners, classes, history, change } = input;
  const start = `${learners} ${learners === 1 ? 'learner is' : 'learners are'} learning with us in ${classes} ${classes === 1 ? 'class' : 'classes'}.`;
  const last = history.at(-1);
  if (!last) return `${start} Results will show here as soon as they are published.`;
  const result = ` In ${last.label} the average score was ${last.average}%.`;
  if (!change) return start + result;
  const by = change.after - change.before;
  return `${start}${result} The ${change.learners} learners with results in both terms ${by > 0 ? `went up by ${by}` : by < 0 ? `went down by ${-by}` : 'held steady'}.`;
}

/**
 * The term an owner should see first: the newest one with a real set of results. A handful published early
 * must not hide the last full term, so a term counts once it has a quarter of the largest term's learners.
 */
export function termToShow(history: readonly TermPoint[]): string | null {
  const most = Math.max(0, ...history.map((t) => t.learners));
  return [...history].reverse().find((t) => t.learners * 4 >= most)?.key ?? null;
}

export type Marks = { came: number; marked: number };
export type PartKey = keyof ScoreComponents;
export type SchoolLearner = {
  id: string; name: string; className: string; score: number | null; before: number | null; attendance: Marks | null; works: number; exams: number;
  /** The parts of the report card that were really scored. */ parts: Partial<Record<PartKey, number>>;
  /** The teacher's own words on the report card. */ good: string; next: string;
};
const FEWEST_MARKS = 3;
export const comes = (marks: Marks | null) => (marks && marks.marked > 0 ? Math.round((marks.came / marks.marked) * 100) : null);

/** Why a learner needs help, from what was really recorded. A learner with nothing recorded is not a worry, only unknown. */
export function helpReason(learner: Pick<SchoolLearner, 'score' | 'before' | 'attendance'>): string | null {
  const { score, before, attendance } = learner;
  if (score != null && score < 50) return `Scored ${score}%`;
  if (score != null && before != null && before - score >= 15) return `Went down from ${before}% to ${score}%`;
  if (attendance && attendance.marked >= FEWEST_MARKS && attendance.came * 2 < attendance.marked) return `Came to ${attendance.came} of ${attendance.marked} lessons`;
  return null;
}

export type SchoolClass = { name: string; learners: number; scored: number; average: number | null };
export function classPicture(learners: readonly SchoolLearner[]): SchoolClass[] {
  const by = new Map<string, SchoolLearner[]>();
  for (const l of learners) by.set(l.className, [...(by.get(l.className) ?? []), l]);
  return [...by].map(([name, all]) => {
    const scores = all.flatMap((l) => (l.score == null ? [] : [l.score]));
    return { name, learners: all.length, scored: scores.length, average: scores.length ? Math.round(mean(scores)) : null };
  }).sort((a, b) => (b.average ?? -1) - (a.average ?? -1) || a.name.localeCompare(b.name));
}

export type Activity = { reports: number; exams: number; works: number; lessons: number; recent: Array<{ id: string; title: string; sat: number; average: number | null; on: string | null }> };

/** One term, one session ("session-2025") or everything ("all"), as the terms it covers, oldest first. */
export const ALL_TIME = 'all';
export const sessionKey = (year: string) => `session-${year}`;
export function termsIn(period: string, known: readonly string[]): string[] {
  const all = [...known].sort();
  return period === ALL_TIME ? all : period.startsWith('session-') ? all.filter((k) => k.startsWith(`${period.slice(8)}-`)) : all.filter((k) => k === period);
}
/** Whole sessions and all time are offered once there is more than one term to put together. */
export function periodChoices(terms: ReadonlyArray<{ key: string; label: string }>, withResults: readonly string[], currentKey: string): Array<{ key: string; label: string }> {
  if (withResults.length < 2) return [];
  const thisYear = currentKey.slice(0, 4);
  const years = [...new Set(withResults.map((k) => k.slice(0, 4)))].sort().reverse();
  const last = years.find((y) => y < thisYear);
  return [...years.map((y) => ({ key: sessionKey(y), label: `${y === thisYear ? 'This session' : y === last ? 'Last session' : 'Session'}, ${y}/${Number(y) + 1}` })), { key: ALL_TIME, label: 'All time' }];
}

export type SchoolPictureData = {
  schoolId: string; schoolName: string;
  /** Learners in the school today, and the classes they are in. */ now: { learners: number; classes: number };
  terms: Array<{ key: string; label: string }>;
  /** Whole sessions, and all time. */ periods: Array<{ key: string; label: string }>;
  term: { key: string; label: string; current: boolean }; currentTerm: string;
  /** The current term has started but its results are not out yet. */ waiting: boolean;
  learners: SchoolLearner[]; history: TermPoint[]; change: Change | null; headline: string;
  /** What was really done in the chosen time. */ activity: Activity;
  more: SchoolMore;
};

export type TopicWeek = { week: number; topic: string; kind: string; when: 'taught' | 'now' | 'past' | 'ahead' };
/** What sits around the results. A part that could not be read is null and named in `failed`, never shown as empty. */
export type SchoolMore = {
  teachers: Array<{ id: string; name: string; classes: string[] }> | null;
  money: { owed: number; invoices: number; late: number; due: string | null } | null;
  book: { id: string; term: string } | null;
  topics: { term: string; state: string; classes: Array<{ id: string; name: string; course: string; weeks: TopicWeek[] }> } | null;
  photos: Array<{ id: string; title: string; src: string }> | null;
  nextTerm: { label: string; starts: string } | null;
  failed: string[];
};
