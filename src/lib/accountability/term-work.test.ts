import { describe, expect, it } from 'vitest';
import { reportMatchesCurrentTerm } from './load-people';
import { sessionTotals } from './class-story';
import { belongsToTerm } from './term-work';
const plans = new Map<string, string | null>([['first', 't1'], ['second', 't2'], ['holiday', null]]);
describe('work stays with its own term', () => {
  it('goes by the class plan before the work’s own term', () => {
    expect(belongsToTerm({ lesson_plan_id: 'first' }, plans, 't2')).toBe(false);
    expect(belongsToTerm({ lesson_plan_id: 'second', term_id: 't1' }, plans, 't2')).toBe(true);
    expect(belongsToTerm({ term_id: 't1' }, plans, 't2')).toBe(false);
  });
  it('keeps a holiday class, which has no school terms', () => expect(belongsToTerm({ lesson_plan_id: 'holiday' }, plans, 't2')).toBe(true));
  it('adds a session from its own terms only', () => {
    const term = (id: string, published: number, taught: number) => ({ id, published, weeks: { taught, total: 8, open: 0 } });
    const room = { id: 'c', terms: [term('a1', 3, 2), term('a2', 4, 5), term('b1', 100, 8)] };
    expect(sessionTotals([room as never], ['a1', 'a2'])).toEqual({ published: 7, taught: 7, total: 16 });
  });
  it('never takes the same term of another session', () => {
    const now = { id: 't1', term_label: 'First Term', academic_year: '2027/2028', is_current: true, start_date: '2027-09-01', end_date: '2027-12-20' };
    const report = { term_id: null, report_term: 'First Term', report_period: '2026/2027', report_date: '2026-12-01', created_at: '2026-12-01' };
    expect(reportMatchesCurrentTerm(report, now, new Map([[now.id, now]]))).toBe(false);
  });
});
