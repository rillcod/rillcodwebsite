/**
 * What releasing a curriculum would do, worked out before anybody presses the button.
 *
 * The office writes in the main curriculum. Schools teach from the released copy. This compares
 * the two term by term and says which term is next, what is new, and who it reaches. The screen,
 * the builder and the release itself all read the same answer.
 */
import { calendarOrder, openTerm, type TurnoverTerm } from '@/lib/academic/school-terms';

export const TERM_NAMES: Record<number, string> = { 1: 'First Term', 2: 'Second Term', 3: 'Third Term' };
type Week = Record<string, unknown>;
type Term = { year?: unknown; term?: unknown; weeks?: unknown };

/** same: schools have it. new: nothing released yet. changed: written differently since. */
export type ReleaseTermState = 'same' | 'new' | 'changed' | 'unwritten' | 'missing';
export interface ReleaseTermRow {
  year: number;
  term: number;
  label: string;
  /** Weeks in the main curriculum. */
  written: number;
  /** Weeks in the copy schools use. */
  released: number;
  state: ReleaseTermState;
  /** Before the term being released: classes there already have their topics. */
  past: boolean;
  topics: { week: number; was: string; now: string }[];
  /** Weeks with the same topic but different detail inside. */
  details: number;
}

const text = (value: unknown) => String(value ?? '').trim();
const topicOf = (week: Week | undefined) => text(week?.topic ?? week?.title);
const yearOf = (term: Term) => (Number(term.year) >= 1 ? Number(term.year) : 1);
const termsOf = (content: unknown): Term[] => {
  const terms = (content as { terms?: unknown } | null)?.terms;
  return Array.isArray(terms) ? terms : [];
};
const weeksOf = (content: unknown, year: number, term: number): Week[] => {
  const found = termsOf(content).find((row) => yearOf(row) === year && Number(row.term) === term);
  return Array.isArray(found?.weeks) ? (found.weeks as Week[]) : [];
};
/** The order of the fields does not matter, only what they say. */
function settled(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(settled);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, settled(entry)]));
}
const same = (a: unknown, b: unknown) => JSON.stringify(settled(a)) === JSON.stringify(settled(b));

/** `inUse` gives the copy schools would teach from in a term, or null when they have none. */
export function releaseTermRows(main: unknown, inUse: (term: number) => unknown, startTerm: number): ReleaseTermRow[] {
  const keys = new Map<string, [number, number]>();
  for (const content of [main, inUse(1), inUse(2), inUse(3)]) {
    for (const row of termsOf(content)) if (Number(row.term) >= 1) keys.set(`${yearOf(row)}:${Number(row.term)}`, [yearOf(row), Number(row.term)]);
  }
  for (const term of [1, 2, 3]) keys.set(`1:${term}`, [1, term]);
  const manyYears = [...keys.values()].some(([year]) => year > 1);
  return [...keys.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([year, term]) => {
    const mine = weeksOf(main, year, term);
    const theirs = weeksOf(inUse(year > 1 ? startTerm : term), year, term);
    const topics: ReleaseTermRow['topics'] = [];
    let details = 0;
    for (let i = 0; i < Math.max(mine.length, theirs.length); i += 1) {
      const was = topicOf(theirs[i]);
      const now = topicOf(mine[i]);
      if (was.toLowerCase() !== now.toLowerCase()) topics.push({ week: Number(mine[i]?.week ?? theirs[i]?.week) || i + 1, was, now });
      else if (!same(mine[i], theirs[i])) details += 1;
    }
    const state: ReleaseTermState = !mine.length ? (theirs.length ? 'missing' : 'unwritten')
      : !theirs.length ? 'new' : topics.length || details ? 'changed' : 'same';
    return {
      year, term, state, topics, details, written: mine.length, released: theirs.length,
      past: year === 1 && term < startTerm,
      label: `${manyYears ? `Year ${year}, ` : ''}${TERM_NAMES[term] ?? `Part ${term}`}`,
    };
  });
}

/**
 * The term to release for. During a term, classes already hold their topics, so it is the next
 * one, unless schools have nothing at all for the term they are in.
 */
export function termToRelease(terms: readonly TurnoverTerm[], today: string, hasTopics: (term: TurnoverTerm) => boolean): TurnoverTerm | null {
  const inOrder = calendarOrder(terms);
  const open = openTerm(inOrder, today);
  if (open && !hasTopics(open)) return open;
  return inOrder.find((term) => !!term.start_date && term.start_date > today) ?? open;
}

export type ReleaseStep = 'write' | 'missing' | 'release' | 'share' | 'done';

/** The one thing left to do. */
export function releaseStep(rows: readonly ReleaseTermRow[], startTerm: number, schoolsWithout: number): ReleaseStep {
  const ahead = rows.filter((row) => !row.past);
  if (ahead.some((row) => row.state === 'missing')) return 'missing';
  if (!rows.some((row) => row.year === 1 && row.term === startTerm && row.written)) return 'write';
  if (ahead.some((row) => row.state === 'new' || row.state === 'changed')) return 'release';
  return schoolsWithout > 0 ? 'share' : 'done';
}

/** What a release brings, in words. Also kept as its record of what changed. */
export function releaseNote(rows: readonly ReleaseTermRow[]): string {
  const parts = rows.filter((row) => !row.past && (row.state === 'new' || row.state === 'changed')).map((row) => {
    if (row.state === 'new') return `${row.label}: ${count(row.written, 'week')} added`;
    const bits = [row.topics.length ? count(row.topics.length, 'topic') + ' changed' : '', row.details ? `${count(row.details, 'week')} improved` : ''];
    return `${row.label}: ${bits.filter(Boolean).join(', ')}`;
  });
  return parts.length ? `${parts.join('. ')}.` : 'Nothing has changed.';
}

/** Which copy most schools would teach from. Where schools differ, the rest are behind. */
export function editionInUse(adoptions: readonly { school_id: string; release_id: string; effective_term_number: number }[], term: number): { releaseId: string | null; bySchool: Map<string, string> } {
  const newest = new Map<string, { release_id: string; effective_term_number: number }>();
  for (const row of adoptions) {
    if (row.effective_term_number > term) continue;
    const held = newest.get(row.school_id);
    if (!held || row.effective_term_number > held.effective_term_number) newest.set(row.school_id, row);
  }
  const bySchool = new Map([...newest].map(([school, row]) => [school, row.release_id]));
  const votes = new Map<string, number>();
  for (const id of bySchool.values()) votes.set(id, (votes.get(id) ?? 0) + 1);
  return { releaseId: [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null, bySchool };
}

/**
 * The released copy a school or family reads for each shared curriculum: the one their
 * school was given, or the newest release when none was. No release, nothing to read.
 */
export function releasedCopies(
  releases: readonly { id: string; source_curriculum_id: string | null; release_number: number | null; published_at?: string | null }[],
  adoptions: readonly { release_id: string; effective_term_number: number | null }[],
): Map<string, string> {
  const given = new Map<string, number>();
  for (const row of adoptions) given.set(row.release_id, Math.max(given.get(row.release_id) ?? 0, Number(row.effective_term_number) || 0));
  const best = new Map<string, (typeof releases)[number]>();
  const newer = (a: (typeof releases)[number], b: (typeof releases)[number]) =>
    Number(given.has(a.id)) - Number(given.has(b.id)) ||
    (given.get(a.id) ?? 0) - (given.get(b.id) ?? 0) ||
    String(a.published_at ?? '').localeCompare(String(b.published_at ?? '')) ||
    Number(a.release_number ?? 0) - Number(b.release_number ?? 0);
  for (const row of releases) {
    if (!row.source_curriculum_id) continue;
    const held = best.get(row.source_curriculum_id);
    if (!held || newer(row, held) > 0) best.set(row.source_curriculum_id, row);
  }
  return new Map([...best].map(([source, row]) => [source, row.id]));
}

export interface ReleaseSummary {
  termLabel: string; session: string; starts: string | null; running: boolean; step: ReleaseStep; note: string;
  rows: ReleaseTermRow[]; schools: { without: string[] };
}

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The one sentence at the top, and why. */
export function releaseHeadline(plan: ReleaseSummary): { title: string; words: string } {
  const when = plan.starts && !plan.running ? ` starts ${day(plan.starts)}` : plan.running ? ' is running now' : ' has no dates yet';
  const term = `${plan.termLabel} ${plan.session}`;
  switch (plan.step) {
    case 'write': return { title: `${plan.termLabel} has not been written yet`, words: `${term}${when}. Write its topics first, then release them here.` };
    case 'missing': return { title: 'Some topics would be lost', words: 'Schools have a term that is no longer in the main curriculum. Put it back before you release, so no class loses its topics.' };
    case 'share': return { title: `${count(plan.schools.without.length, 'school')} still ${plan.schools.without.length === 1 ? 'needs' : 'need'} this curriculum`, words: `${term}${when}. Everything written is released. Give the same copy to the schools without it.` };
    case 'done': return { title: 'Schools have everything you have written', words: `${term}${when}. There is nothing to release.` };
    default: {
      const first = plan.rows.find((row) => !row.past && (row.state === 'new' || row.state === 'changed'));
      return { title: `${first?.label ?? plan.termLabel} ${first?.state === 'changed' ? 'has changes to release' : 'is ready to release'}`, words: `${term}${when}. ${plan.note}` };
    }
  }
}
