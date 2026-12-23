import { describe, expect, it } from 'vitest';
import { byNeed, fromLastTerm, schemeCoverage, taughtWeeks, weeksLeftInTerm, type CarriedTopic, type CoverageRow, type SchemeWeek } from './term-scheme';

const week = (n: number, extra: Partial<SchemeWeek> = {}): SchemeWeek => ({
  week: n, starts: '', startsOn: null, topic: `Topic ${n}`, kind: 'lesson', points: [], goals: [], taught: false, carried: false, edited: false, ...extra,
});
const five = (taught: number[], carried: number[] = []) => [1, 2, 3, 4, 5].map((n) => week(n, { taught: taught.includes(n), carried: carried.includes(n) }));
const running = (weeks: SchemeWeek[], currentWeek: number, weeksLeft: number | null = 9) => schemeCoverage({ weeks, currentWeek, state: 'running', weeksLeft });

describe('covering the scheme without gaps', () => {
  it('names a topic that was jumped over and teaches it next', () => {
    expect(running(five([1, 3]), 4)).toMatchObject({ level: 'gaps', skipped: [2], words: 'Skipped week 2.', next: { week: 2, topic: 'Topic 2' } });
  });
  it('teaches what last term passed on before anything new', () => {
    const owed: CarriedTopic = { planId: 'old', week: 8, topic: 'Loops', from: 'First Term', taught: false };
    expect(schemeCoverage({ weeks: five([1]), currentWeek: 2, state: 'running', weeksLeft: 9, carriedIn: [owed] }).next).toEqual({ week: 8, topic: 'Loops', from: 'First Term' });
  });
  it('tells silence, falling behind and running out of weeks apart', () => {
    expect(running(five([]), 3).level).toBe('silent');
    expect(running(five([1]), 4)).toMatchObject({ level: 'behind', words: 'Weeks 2 and 3 not marked as taught.' });
    expect(running(five([1, 2]), 3, 2)).toMatchObject({ level: 'tight', words: 'Not enough weeks: 3 topics left, 2 teaching weeks.' });
    expect(running(five([1, 2]), 3, 3).level).toBe('ok');
    expect(running(five([]), 1).level).toBe('ok');
  });
  it('does not let unfinished topics disappear when the term ends', () => {
    const over = (weeks: SchemeWeek[]) => schemeCoverage({ weeks, currentWeek: null, state: 'finished', weeksLeft: 0 });
    expect(over(five([1, 2, 3]))).toMatchObject({ level: 'unfinished', open: [4, 5] });
    expect(over(five([1, 2, 3], [4, 5])).level).toBe('done');
    // Topics have run past their dates, but the term still has weeks to teach them.
    expect(schemeCoverage({ weeks: five([1, 2, 3, 4]), currentWeek: null, state: 'finished', weeksLeft: 3 }).level).toBe('ok');
  });
  it('counts a week as taught only when all its lessons were', () => {
    const rows = [{ week_number: 1, session_number: 1 }, { week_number: 1, session_number: 2 }, { week_number: 2, session_number: 1 }];
    expect(taughtWeeks(rows, 2)).toEqual([1]);
    expect(taughtWeeks(rows, 1)).toEqual([1, 2]);
  });
  it('does not treat a test week as a topic, but gives it its week', () => {
    const weeks = [...five([1, 2, 3, 4]), week(6, { kind: 'exam' })];
    expect(schemeCoverage({ weeks, currentWeek: null, state: 'finished', weeksLeft: 0 }).open).toEqual([5]);
    expect(running(weeks, 5, 2).level).toBe('ok');
    expect(running(weeks, 5, 1)).toMatchObject({ level: 'tight', words: 'Not enough weeks: 1 topic left, 0 teaching weeks.' });
  });
  it('brings back what last term left undecided', () => {
    const planData = { carried_weeks: [3], weeks: [1, 2, 3, 4].map((n) => ({ week: n, topic: n === 4 ? 'End of term examination' : `Old ${n}` })) };
    const left = fromLastTerm([{ id: 'old', planData, taught: [1] }], 'First Term');
    expect(left.unsettled).toEqual({ topics: 1, from: 'First Term' });
    expect(left.carriedIn?.map((item) => item.topic)).toEqual(['Old 3']);
    expect(schemeCoverage({ weeks: five([]), currentWeek: null, state: 'not_started', weeksLeft: 12, unsettled: left.unsettled }).level).toBe('unsettled');
  });
  it('counts the weeks left, this one included', () => {
    expect(weeksLeftInTerm('2026-09-01', '2026-12-20', new Date('2026-12-14T09:00:00Z'))).toBe(1);
    expect(weeksLeftInTerm('2026-09-01', '2026-12-20', new Date('2026-12-21T09:00:00Z'))).toBe(0);
    expect(weeksLeftInTerm(null, null)).toBeNull();
  });
  it('puts classes with no topics first and finished ones last', () => {
    const row = (className: string, level: CoverageRow['coverage']['level']): CoverageRow => ({ id: className, classId: className, className, courseTitle: '', schoolId: 's', schoolName: 'S', teacher: '', coverage: { level, words: '', next: null, open: [], skipped: [] } });
    expect([row('A', 'done'), row('B', 'gaps'), row('C', 'none'), row('D', 'ok')].sort(byNeed).map((r) => r.className)).toEqual(['C', 'B', 'D', 'A']);
  });
});
