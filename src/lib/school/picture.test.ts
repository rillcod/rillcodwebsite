import { describe, expect, it } from 'vitest';
import { fairChange, schoolHeadline, scoreBands, termHistory, type PublishedResult } from './picture';

const r = (id: string, term: string, period: string, score: number | null): PublishedResult => ({ student_id: id, report_term: term, report_period: period, overall_score: score });
const both = ['a', 'b', 'c', 'd', 'e'].flatMap((id) => [r(id, 'Third Term', '2025/2026', 50), r(id, 'First Term', '2026/2027', 60)]);

describe('what a school owner sees', () => {
  it('puts terms in order across sessions and counts a learner on two courses once', () => {
    const history = termHistory([...both, r('a', 'First Term', '2026/2027', 80), r('z', 'First Term', '2026/2027', null)]);
    expect(history.map((t) => [t.label, t.learners, t.average])).toEqual([['Third Term 2025/2026', 5, 50], ['First Term 2026/2027', 5, 62]]);
  });
  it('compares only learners with results in both terms, and only when there are enough', () => {
    expect(fairChange([...both, r('new', 'First Term', '2026/2027', 100)])).toMatchObject({ learners: 5, before: 50, after: 60 });
    expect(fairChange(both.slice(0, 8))).toBeNull();
  });
  it('says it in plain words, and says nothing about change it cannot know', () => {
    expect(schoolHeadline({ learners: 1, classes: 1, history: [], change: null })).toBe('1 learner is learning with us in 1 class. Results will show here as soon as they are published.');
    expect(schoolHeadline({ learners: 9, classes: 2, history: termHistory(both), change: fairChange(both) })).toContain('went up by 10');
  });
  it('keeps learners with no result in the count', () => {
    expect(scoreBands([80, 60, 20, null]).map((b) => b.count)).toEqual([1, 1, 1, 1]);
  });
});
