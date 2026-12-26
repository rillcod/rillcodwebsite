import { describe, expect, it } from 'vitest';
import { factsLine, nextStep, totals, type ClassFacts, type ClassProgressRow } from './class-progress';
import { planProgress, reportTopics, schemePosition, schemeWeeks } from './term-scheme';

const plan = { weeks: Array.from({ length: 8 }, (_, i) => ({ week: i + 1, topic: `Topic ${i + 1}` })), carried_weeks: [8] };
const at = (taught: number[], now: string) => {
  const weeks = schemeWeeks(plan, '2026-09-01', taught);
  return planProgress({ weeks, ...schemePosition(weeks, '2026-09-01', new Date(now)) }, 2);
};
const facts: ClassFacts = { learners: 20, registers: 3, marked: 5, waiting: 0, published: 0, drafts: 0 };
const row = (over: Partial<ClassProgressRow>, f: Partial<ClassFacts> = {}) => ({
  id: 'p', classId: 'c', className: 'A', courseTitle: '', schoolId: 's', schoolName: '', teacher: '',
  coverage: { level: 'ok', words: '', next: null, open: [], skipped: [] }, progress: at([1, 2, 3, 4, 5, 6, 7], '2026-12-26'), facts: { ...facts, ...f }, ...over,
}) as ClassProgressRow;

describe('class progress', () => {
  it('counts the weeks of this class, not a fixed number', () => {
    expect(at([1, 2, 3], '2026-09-23')).toMatchObject({ taught: 3, total: 7, percent: 43, lastTopic: 'Topic 3', nextTopic: 'Topic 4', confirm: [], sessions: 2 });
    expect(at([], '2026-12-26').confirm).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(at([1, 2, 3, 4, 5, 6, 7], '2026-12-26').percent).toBe(100);
  });

  it('offers one next step, in the order the work happens', () => {
    expect(nextStep(row({}, { learners: 0 }), true)?.kind).toBe('learners');
    expect(nextStep(row({ id: null, progress: undefined }), true)?.kind).toBe('topics');
    expect(nextStep(row({ progress: at([], '2026-12-26') }, { waiting: 4 }), true)).toMatchObject({ kind: 'confirm', words: 'All 7 past weeks were taught' });
    expect(nextStep(row({}, { waiting: 1 }), true)?.words).toBe('Mark 1 paper');
    expect(nextStep(row({}, { drafts: 5, published: 10 }), true)?.words).toBe('Write 5 results');
    expect(nextStep(row({}, { drafts: 5, published: 15 }), true)?.words).toBe('Check and publish 5 results');
    expect(nextStep(row({}, { published: 20 }), true)).toBeNull();
    expect(nextStep(row({}), false)).toBeNull();
  });

  it('says it in plain words and adds up classes', () => {
    expect(factsLine(facts)).toBe('20 learners · 3 registers · 5 pieces of work marked · 0 of 20 results out');
    expect(totals([row({}), row({ progress: undefined })])).toEqual({ taught: 7, total: 7, percent: 100 });
    expect(totals([])).toEqual({ taught: 0, total: 0, percent: 0 });
  });
});

describe('topics printed on a report', () => {
  const week = (topic: string, taught: boolean, kind: 'lesson' | 'test' | 'exam' = 'lesson') => ({ topic, taught, kind });
  it('takes the last topic taught and the next one to come, passing over tests', () => {
    expect(reportTopics([week('Variables', true), week('Loops', true), week('First Test', true, 'test'), week('Functions', false)])).toEqual({ finished: 'Loops', next: 'Functions', taught: ['Variables', 'Loops'] });
  });
  it('says nothing when no week was marked as taught', () => {
    expect(reportTopics([week('Variables', false)])).toBeNull();
  });
});
