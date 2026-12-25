import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gradeBandOf, gradeSpread } from './grade-spread';

const report = (overall_grade: string | null, overall_score: number | null, is_published = true) => ({ overall_grade, overall_score, is_published, calculation_mode: 'manual' });

describe('grade chart', () => {
  it('puts each learner in one bar and works out the average', () => {
    const reports = { a: report('A1', 80), b: report('B3', 66), c: report('C5', 55), d: report('F9', 20), e: report('D7', 46) };
    const spread = gradeSpread(['a', 'b', 'c', 'd', 'e', 'nobody', 'a'], reports);
    expect(spread.bars.map((bar) => bar.count)).toEqual([1, 1, 1, 1, 0, 1]);
    expect(spread).toMatchObject({ graded: 5, waiting: 1, passed: 3, average: 53 });
  });
  it('reads older single-letter grades', () => {
    expect(['A', 'b ', 'F'].map((grade) => gradeBandOf(report(grade, 70)))).toEqual(['A1', 'B2-B3', 'F9']);
  });
  it('does not call an unfinished draft a fail', () => {
    expect(gradeBandOf(report('F9', 0, false))).toBeNull();
    expect(gradeBandOf(report('F9', 0, true))).toBe('F9');
    expect(gradeBandOf(report('F9', 28, false))).toBe('F9');
    expect(gradeBandOf(report(null, 90))).toBeNull();
    expect(gradeBandOf(undefined)).toBeNull();
  });
  it('says nothing about an average it does not have', () => {
    expect(gradeSpread(['x'], {})).toMatchObject({ graded: 0, waiting: 1, average: null });
  });
  it('stays on the Publish page at every screen size', () => {
    const page = readFileSync('src/app/dashboard/results/page.tsx', 'utf8');
    const before = page.slice(0, page.indexOf('<ResultGradeChart')).slice(-160);
    expect(page).toContain('<ResultGradeChart');
    expect(before).not.toMatch(/hidden (sm|md|lg|xl):/);
  });
});
