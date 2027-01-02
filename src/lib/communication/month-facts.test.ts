import { describe, expect, it } from 'vitest';
import { hasNews, sayMonth, taughtAndNext, type MonthFacts } from './month-facts';
const quiet: MonthFacts = { name: 'Testa', taught: [], next: null, attendance: null, onlineClasses: 0, homework: 0, tests: 0, newResult: false, lessonsOpened: 0, points: 0 };
describe('the monthly note to a parent', () => {
  const plan = { id: 'p', plan_data: { weeks: [{ week: 1, topic: 'Shapes' }, { week: 2, topic: 'Loops' }, { week: 3, topic: 'Games' }] } };
  const tick = (week_number: number, completed_at: string) => ({ lesson_plan_id: 'p', week_number, completed_at });
  it('says what was taught this month and what comes next', () =>
    expect(taughtAndNext([tick(1, '2026-11-20'), tick(2, '2027-01-20')], [plan], '2027-01-01')).toEqual({ taught: ['Loops'], next: 'Games' }));
  it('has nothing to say when nothing was recorded, and never reports a missing register as absence', () => { expect(hasNews(quiet)).toBe(false); expect(sayMonth(quiet)).toEqual([]); });
  it('shows a real 0% when the register was marked', () => expect(sayMonth({ ...quiet, attendance: 0 })).toEqual([['Came to class', '0% of the lessons marked']]));
});
