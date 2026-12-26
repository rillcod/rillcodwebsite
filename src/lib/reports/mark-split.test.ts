import { beforeEach, describe, expect, it } from 'vitest';
import { hostAssessmentMetricFields, hostSchoolTotal, markFromEarned } from '@/lib/academic/host-marks';
import { convertPapers, recallSplit, rememberSplit, sameSplit, splitOfClass, splitOfMetrics, DEFAULT_SPLIT, type MarkSplit } from './mark-split';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) } });
const forty: MarkSplit = { mode: 'one_test_exam', t1: 40, t2: 20, exam: 60 };
const papers = (a: number | null, b: number | null, e: number | null) => ({
  first_test: a === null ? null : markFromEarned(a, 20), second_test: b === null ? null : markFromEarned(b, 20), examination: e === null ? null : markFromEarned(e, 60),
});

describe('mark split', () => {
  beforeEach(() => store.clear());

  it('adds the two tests together when a class moves to 40 + 60, and the total stays', () => {
    const next = convertPapers(papers(15, 18, 48), forty);
    expect(next.first_test).toMatchObject({ earned: 33, max: 40 });
    expect(next.second_test).toBeNull();
    expect(hostSchoolTotal(next, ['first_test', 'examination'])?.percent).toBe(hostSchoolTotal(papers(15, 18, 48))?.percent);
  });
  it('never invents a second test or an empty mark', () => {
    expect(convertPapers({ first_test: markFromEarned(30, 40), second_test: null, examination: null }, DEFAULT_SPLIT)).toMatchObject({ first_test: { earned: 15 }, second_test: null, examination: null });
  });
  it('reads back what either screen saved', () => {
    const saved = hostAssessmentMetricFields(convertPapers(papers(15, 18, 48), forty), ['first_test', 'examination']);
    expect(sameSplit(splitOfMetrics(saved)!, forty)).toBe(true);
  });
  it('one learner without a second test does not turn a three-paper class into two', () => {
    expect(splitOfMetrics(hostAssessmentMetricFields(papers(15, null, 40), ['first_test', 'examination']))?.mode).toBe('three_papers');
  });
  it('follows the newest result of the class', () => {
    const old = { updated_at: '2026-01-01', engagement_metrics: hostAssessmentMetricFields(papers(1, 2, 3)) };
    const now = { updated_at: '2026-02-01', engagement_metrics: hostAssessmentMetricFields({ first_test: markFromEarned(30, 40), second_test: null, examination: markFromEarned(50, 60) }, ['first_test', 'examination']) };
    expect(splitOfClass([old, now])).toMatchObject({ mode: 'one_test_exam', t1: 40 });
    expect(splitOfClass([])).toBeNull();
  });
  it('a new class starts the way the school marks', () => {
    rememberSplit({ classId: 'a', schoolId: 's' }, forty);
    expect(recallSplit({ classId: 'b', schoolId: 's' })).toEqual(forty);
    expect(recallSplit({ classId: 'b', schoolId: 'other' })).toBeNull();
  });
});
