import { describe, expect, it } from 'vitest';
import { allocateBalancedAcademicScores } from './clarity';

describe('allocateBalancedAcademicScores', () => {
  it('normalizes remaining academic weights to 100 and balances earned marks to exact overall total', () => {
    // 5 academic components whose raw weights sum to 90 (because 10% attendance was split out)
    const rows = allocateBalancedAcademicScores(
      [
        { key: 'theory', value: 83, weight: 25 },
        { key: 'practical', value: 76, weight: 25 },
        { key: 'assignments', value: 81, weight: 20 },
        { key: 'classwork', value: 78, weight: 10 },
        { key: 'assessment', value: 80, weight: 10 },
      ],
      80,
    );

    const maxSum = rows.reduce((s, r) => s + r.maxMarks, 0);
    const earnedSum = rows.reduce((s, r) => s + r.earned, 0);
    expect(maxSum).toBe(100);
    expect(earnedSum).toBe(80);
    for (const r of rows) {
      expect(Number.isInteger(r.maxMarks)).toBe(true);
      expect(Number.isInteger(r.earned)).toBe(true);
      expect(r.earned).toBeLessThanOrEqual(r.maxMarks);
      expect(r.earned).toBeGreaterThanOrEqual(0);
    }
  });

  it('handles 0 overall and 100 overall cleanly without overflow', () => {
    const zero = allocateBalancedAcademicScores(
      [
        { key: 'theory', value: 0, weight: 40 },
        { key: 'practical', value: 0, weight: 60 },
      ],
      0,
    );
    expect(zero.reduce((s, r) => s + r.earned, 0)).toBe(0);
    expect(zero.reduce((s, r) => s + r.maxMarks, 0)).toBe(100);

    const full = allocateBalancedAcademicScores(
      [
        { key: 'theory', value: 100, weight: 30 },
        { key: 'practical', value: 100, weight: 70 },
      ],
      100,
    );
    expect(full.reduce((s, r) => s + r.earned, 0)).toBe(100);
    expect(full.map((r) => r.earned)).toEqual([30, 70]);
  });
});
