import type { CoverageRow } from '@/lib/academic/term-scheme';

/** What has really happened in a class this term. Every number is a saved record, never a guess. */
export interface ClassFacts {
  learners: number;
  registers: number;
  marked: number;
  waiting: number;
  published: number;
  drafts: number;
}
export type ClassProgressRow = CoverageRow & { facts: ClassFacts };

export type NextStep =
  | { kind: 'topics' | 'learners' | 'mark' | 'write' | 'publish'; words: string }
  | { kind: 'confirm'; words: string; weeks: number[] }
  | null;

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The one thing to do next for this class, in the order the work happens. */
export function nextStep(row: ClassProgressRow, termOver: boolean): NextStep {
  const { facts } = row;
  if (!facts.learners) return { kind: 'learners', words: 'Add learners' };
  if (!row.id) return { kind: 'topics', words: 'Open the topics' };
  const weeks = row.progress?.confirm ?? [];
  if (weeks.length) return { kind: 'confirm', weeks, words: weeks.length === 1 ? `Week ${weeks[0]} was taught` : `All ${weeks.length} past weeks were taught` };
  if (facts.waiting) return { kind: 'mark', words: `Mark ${count(facts.waiting, 'paper')}` };
  const missing = Math.max(0, facts.learners - facts.published - facts.drafts);
  if (termOver && missing) return { kind: 'write', words: `Write ${count(missing, 'result')}` };
  if (facts.drafts) return { kind: 'publish', words: `Check and publish ${count(facts.drafts, 'result')}` };
  return null;
}

/** One plain line under the class name. */
export function factsLine(facts: ClassFacts): string {
  return [
    count(facts.learners, 'learner'),
    count(facts.registers, 'register'),
    `${count(facts.marked, 'piece')} of work marked`,
    `${facts.published} of ${count(facts.learners, 'result')} out`,
  ].join(' · ');
}

/** Whole weeks taught across the classes on screen. */
export function totals(rows: readonly ClassProgressRow[]) {
  const taught = rows.reduce((sum, row) => sum + (row.progress?.taught ?? 0), 0);
  const total = rows.reduce((sum, row) => sum + (row.progress?.total ?? 0), 0);
  return { taught, total, percent: total ? Math.round((taught / total) * 100) : 0 };
}
