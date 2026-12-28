import { describe, expect, it } from 'vitest';
import { classPicture, helpReason, termToShow, type SchoolLearner } from './picture';

const term = (key: string, learners: number) => ({ key, label: key, learners, average: 60 });
const learner = (over: Partial<SchoolLearner>): SchoolLearner => ({ id: 'a', name: 'A', className: 'Basic 4', score: null, before: null, attendance: null, works: 0, exams: 0, parts: {}, good: '', next: '', ...over });

describe('what a school owner is shown', () => {
  it('opens on the last full term when only a few new results are out', () => {
    expect(termToShow([term('2025-3', 100), term('2026-1', 3)])).toBe('2025-3');
    expect(termToShow([term('2025-3', 100), term('2026-1', 60)])).toBe('2026-1');
    expect(termToShow([])).toBeNull();
  });

  it('says why a learner needs help, and only from what was recorded', () => {
    expect(helpReason(learner({}))).toBeNull();
    expect(helpReason(learner({ score: 42 }))).toBe('Scored 42%');
    expect(helpReason(learner({ score: 60, before: 80 }))).toBe('Went down from 80% to 60%');
    expect(helpReason(learner({ attendance: { came: 1, marked: 4 } }))).toBe('Came to 1 of 4 lessons');
    expect(helpReason(learner({ attendance: { came: 0, marked: 2 } }))).toBeNull();
  });

  it('gives a class without results no average', () => {
    expect(classPicture([learner({ score: 80 }), learner({ id: 'b' }), learner({ id: 'c', className: 'JSS 1' })])).toEqual([
      { name: 'Basic 4', learners: 2, scored: 1, average: 80 },
      { name: 'JSS 1', learners: 1, scored: 0, average: null },
    ]);
  });
});
