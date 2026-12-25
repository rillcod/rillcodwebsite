import { describe, expect, it } from 'vitest';
import {
  billedLearners, buildWeeklyCheck, cleanTargets, nextActions, paidLearners, pickTerm, targetsFor, termWindow, lastSevenDays,
  type CheckInvoice, type CheckTerm,
} from './weekly-check';

const terms: CheckTerm[] = [
  { academic_year: '2026/2027', term_number: 1, term_label: 'First Term', start_date: '2026-09-01', end_date: '2026-12-20' },
  { academic_year: '2026/2027', term_number: 2, term_label: 'Second Term', start_date: '2027-01-08', end_date: '2027-04-15' },
];
const inv = (o: Partial<CheckInvoice>): CheckInvoice => ({
  id: Math.random().toString(), school_id: 'a', stream: 'school', status: 'sent', amount: 100, created_at: '2026-11-01T00:00:00Z', ...o,
});
const meta = { academic_year: 2026, period_label: '2026/2027', term_number: 1 };
const line = (quantity: number, total: number, description = 'Programme') => ({ quantity, total, description });

describe('the Weekly check', () => {
  it('keeps showing the term just ended until the next one starts', () => {
    expect(pickTerm(terms, '2026-12-25')?.term_number).toBe(1);
    expect(pickTerm(terms, '2027-01-08')?.term_number).toBe(2);
    expect(pickTerm(terms, '2026-12-25', '2026/2027:2')?.term_number).toBe(2);
    expect(termWindow(terms, terms[0])).toEqual({ from: '2026-09-01', before: '2027-01-08' });
  });

  it('reads learners off the bill, and a package off the class lists', () => {
    expect(billedLearners(inv({ items: [line(176, 1_760_000), line(52, 780_000), line(1, -762_000, 'School Share')] }), 9)).toBe(228);
    expect(billedLearners(inv({ items: [line(1, 400_000, 'School Package (All Students)')] }), 55)).toBe(55);
  });

  it('counts a part-paid bill as part of its learners, with an earlier deposit included', () => {
    const items = [line(10, 200_000), line(1, -60_000, 'School Share'), line(1, -100_000, 'Less Previous Deposit / Payment')];
    expect(paidLearners(inv({ amount: 40_000, items }), 0)).toBe(7);
    expect(paidLearners(inv({ amount: 100, amount_paid: 50, items: [line(9, 100)] }), 0)).toBe(4);
    expect(paidLearners(inv({ items: [line(9, 100)] }), 0)).toBe(0);
  });

  const build = (invoices: CheckInvoice[]) => buildWeeklyCheck({
    term: terms[0], window: termWindow(terms, terms[0]),
    schools: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }, { id: 'c', name: 'Closed' }],
    learnersBySchool: new Map([['a', 23], ['b', 12]]), registerBySchool: new Map([['b', 8]]),
    invoices, now: new Date('2026-12-25'),
  });

  it('counts only this term as paid, but everything still owed', () => {
    const c = build([
      inv({ metadata: meta, status: 'paid', items: [line(23, 100)] }),
      inv({ metadata: { ...meta, academic_year: 2025, period_label: '2025/2026', term_number: 3 }, status: 'overdue', amount: 500, amount_remaining: 500, items: [line(5, 500)] }),
      inv({ metadata: meta, status: 'cancelled', amount: 999, items: [line(99, 999)] }),
      inv({ stream: 'individual', status: 'paid', portal_user_id: 'u' }),
      inv({ stream: 'individual', status: 'paid', portal_user_id: 'u' }),
    ]);
    expect(c.paidLearners).toBe(24);
    expect(c.owed).toBe(500);
    expect(c.overdue).toBe(500);
    expect(c.schools.map((s) => s.name)).toEqual(['Alpha', 'Beta']);
  });

  it('puts unbilled schools first and never lists more than three things', () => {
    const c = build([inv({ metadata: meta, status: 'overdue', amount_remaining: 300, items: [line(23, 300)] })]);
    const a = nextActions(c, targetsFor('2026/2027', 2, null), 1);
    expect(a).toHaveLength(3);
    expect(a[0].title).toBe('Send bills to 1 school');
    expect(a[1].title).toContain('Alpha');
    expect(a[2].title).toBe('Meet 2 more school owners');
    // With nothing recorded, every other figure is a guess, so that comes first.
    expect(nextActions(c, targetsFor('2026/2027', 2, null), 1, 0)[0].title).toBe('Record the money you have received');
  });

  it('uses saved targets over the plan and ignores nonsense', () => {
    expect(targetsFor('2026/2027', 3, null).learners).toBe(1500);
    expect(targetsFor('2026/2027', 3, { '2026/2027:3': { learners: 1700 } })).toMatchObject({ learners: 1700, received: 12_000_000 });
    expect(cleanTargets({ learners: -1, received: 'x', owners: 4 })).toEqual({ owners: 4 });
  });

  it('counts the last seven days, whichever day it is opened', () => {
    expect(lastSevenDays('2026-12-25')).toEqual({ from: '2026-12-19', to: '2026-12-25' });
    expect(lastSevenDays('2027-01-04').from).toBe('2026-12-29');
  });
});
