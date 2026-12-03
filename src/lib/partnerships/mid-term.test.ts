import { describe, expect, it } from 'vitest';
import {
  analyzeTermWindow,
  buildMidTermNote,
  resolveActiveAndNextTerms,
  suggestProRataAmount,
} from './mid-term';

describe('partnership mid-term joiner helpers', () => {
  const term = {
    id: 't-2',
    term_label: 'Second Term',
    academic_year: '2025/2026',
    is_current: true,
    start_date: '2026-01-12',
    end_date: '2026-04-05', // 12 weeks
  };

  it('recognizes a full-term start at the beginning of the term', () => {
    const res = analyzeTermWindow(term, '2026-01-12');
    expect(res).not.toBeNull();
    expect(res?.isMidTerm).toBe(false);
    expect(res?.totalWeeks).toBe(12);
    expect(res?.remainingWeeks).toBe(12);
    expect(res?.currentWeek).toBe(1);
  });

  it('detects a mid-term joiner and computes remaining weeks cleanly', () => {
    // 28 days in = start of Week 5 of 12 -> 8 weeks remaining
    const res = analyzeTermWindow(term, '2026-02-09');
    expect(res).not.toBeNull();
    expect(res?.isMidTerm).toBe(true);
    expect(res?.currentWeek).toBe(5);
    expect(res?.remainingWeeks).toBe(8);
    expect(res?.summaryLabel).toContain('Week 5 of 12');
  });

  it('suggests clean rounded pro-rata amounts for Naira and smaller currencies', () => {
    // 8/12 of 30,000 = 20,000
    expect(suggestProRataAmount(30000, 8, 12)).toBe(20000);
    // 7/12 of 25,000 = 14,583.33 -> rounds cleanly to 14,500
    expect(suggestProRataAmount(25000, 7, 12)).toBe(14500);
    // Small USD/GBP rate: 7/12 of 100 = 58.33 -> rounds to 60
    expect(suggestProRataAmount(100, 7, 12)).toBe(60);
    // Full term stays exact
    expect(suggestProRataAmount(25000, 12, 12)).toBe(25000);
  });

  it('resolves active and next upcoming academic terms accurately', () => {
    const terms = [
      { id: 't-1', term_label: 'First Term', academic_year: '2025/2026', is_current: false, start_date: '2025-09-08', end_date: '2025-12-12' },
      term,
      { id: 't-3', term_label: 'Third Term', academic_year: '2025/2026', is_current: false, start_date: '2026-04-27', end_date: '2026-07-24' },
    ];
    const { active, next } = resolveActiveAndNextTerms(terms, '2026-02-15');
    expect(active?.id).toBe('t-2');
    expect(next?.id).toBe('t-3');
  });

  it('formats a clear mid-term onboarding note', () => {
    const analysis = analyzeTermWindow(term, '2026-02-09')!;
    expect(buildMidTermNote(term, analysis)).toBe(
      'Mid-term onboarding: Week 5 of 12 (8 weeks remaining in Second Term, 2025/2026).',
    );
  });
});
