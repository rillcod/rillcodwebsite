import { describe, expect, it } from 'vitest';
import { inSchoolYear, weeksAcrossClasses, weeksWithStatus } from './taught-rows';

const row = (week_number: number, status = 'completed', year = '2026/2027') =>
  ({ term_number: 1, week_number, status, teacher_notes: 'private', lesson_plans: { academic_terms: { academic_year: year } } });

describe('weeks recorded as taught', () => {
  it('counts a week once however many classes did it', () => {
    expect(weeksWithStatus([row(1), row(1), row(2), row(3, 'skipped')], 'completed')).toBe(2);
  });
  it('leaves out the same term of another year, but keeps rows that do not say', () => {
    expect(inSchoolYear(row(1, 'completed', '2025/2026'), '2026/2027')).toBe(false);
    expect(inSchoolYear({ status: 'completed' }, '2026/2027')).toBe(true);
  });
  it('gives the shared curriculum one line a week with the number of classes', () => {
    const weeks = weeksAcrossClasses([row(1, 'pending'), row(1), row(1), row(2, 'skipped'), row(3, 'completed', '2025/2026')], '2026/2027');
    expect(weeks.map((week) => [week.week_number, week.status, week.classes_taught])).toEqual([[1, 'completed', 2], [2, 'skipped', 0]]);
    expect(weeks.every((week) => week.teacher_notes === null && !('lesson_plans' in week))).toBe(true);
  });
});
