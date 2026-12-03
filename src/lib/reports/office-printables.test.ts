import { describe, expect, it } from 'vitest';
import { parseMarkSheetTextForRoster } from './office-printables';

describe('parseMarkSheetTextForRoster', () => {
  const roster = [
    { id: 's1', full_name: 'Adaobi Okafor' },
    { id: 's2', full_name: 'Tunde Bello' },
    { id: 's3', full_name: 'Chidi Eze' },
  ];

  it('treats a single score per student as Exam-only without inventing fake classwork or attendance marks', () => {
    const parsed = parseMarkSheetTextForRoster(
      `1. Adaobi Okafor 84\n2. Tunde Bello 72`,
      roster,
    );
    expect(parsed).toEqual([
      { studentId: 's1', studentName: 'Adaobi Okafor', theory_score: 84 },
      { studentId: 's2', studentName: 'Tunde Bello', theory_score: 72 },
    ]);
  });

  it('parses 1st Test (/20) + Exam (/60) and 3-paper (20/20/60) school formats accurately', () => {
    const parsed = parseMarkSheetTextForRoster(
      `1. Adaobi Okafor | 16 | 18 | 51\n2. Chidi Eze | 15 | 48`,
      roster,
    );
    expect(parsed[0]).toMatchObject({
      studentId: 's1',
      first_test_earned: 16,
      second_test_earned: 18,
      examination_earned: 51,
      assessment_score: 85,
      theory_score: 85,
    });
    expect(parsed[1]).toMatchObject({
      studentId: 's3',
      first_test_earned: 15,
      examination_earned: 48,
      assessment_score: 75,
      theory_score: 80,
    });
  });
});
