import { describe, expect, it } from 'vitest';
import { termAverages } from './term-averages';

describe('termAverages', () => {
  it('gives one average for each term, oldest first', () => {
    expect(termAverages([
      { report_term: 'First Term', report_period: '2026/2027', overall_score: 90 },
      { report_term: 'Third Term', report_period: '2025/2026', overall_score: 60, theory_score: 50 },
      { report_term: 'Third Term', report_period: '2025/2026', overall_score: '81', theory_score: null },
      { report_term: 'Second Term', report_period: '2025/2026', overall_score: 40 },
    ])).toEqual([
      { term: 'Second Term · 2025/2026', Overall: 40, Theory: null, Practical: null },
      { term: 'Third Term · 2025/2026', Overall: 71, Theory: 50, Practical: null },
      { term: 'First Term · 2026/2027', Overall: 90, Theory: null, Practical: null },
    ]);
  });
  it('leaves out results with no term and copes with none', () => {
    expect(termAverages([{ overall_score: 50 }])).toEqual([]);
    expect(termAverages([])).toEqual([]);
  });
});
