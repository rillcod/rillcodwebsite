import { describe, expect, it } from 'vitest';
import { invoiceOutstandingAmount } from './invoice-state';
import { isCovered, riverOf, type RiverInvoice } from './school-river';
import { lineUp, owes, type PriceTerms } from './who-paid';

const bill = (id: string, year: number, term: number, amount: number, more: Partial<RiverInvoice> = {}, learners = 69, deposit = 0): RiverInvoice => ({
  id, school_id: 's', status: 'sent', amount, amount_paid: 0, created_at: '2026-05-01', invoice_number: id,
  items: [{ total: amount + deposit, quantity: learners }, ...(deposit ? [{ total: -deposit, quantity: 1, description: 'Less Previous Deposit / Payment' }] : [])],
  metadata: { academic_year: year, term_number: term, student_count: learners }, ...more,
});
const terms: PriceTerms = { how: 'receipt', fee: 15000, classPrices: {}, people: {}, keep: 0, pct: 70, online: false };
const kids = ['Ada Obi', 'Ben Eze'].map((name, i) => ({ id: `k${i}`, name, grade: 'JSS 1', classId: 'c', className: 'JSS' }));

describe('the river of one school', () => {
  it('holds what the school paid above the bill, and says so', () => {
    const river = riverOf({ invoices: [bill('a', 2025, 3, 724_500)], handed: [{ term: '2025-3', amount: 900_000 }] });
    expect(river.balance).toBe(175_500);
    expect(river.bends[0]).toMatchObject({ due: 724_500, got: 900_000, left: 0, spare: 175_500 });
    expect(river.credits).toEqual({ a: 724_500 });
  });
  it('lets the extra pay the next invoice, which is then partly open', () => {
    const river = riverOf({ invoices: [bill('a', 2025, 3, 724_500), bill('b', 2026, 1, 300_000)], handed: [{ term: '2025-3', amount: 900_000 }] });
    expect(river.credits.b).toBe(175_500);
    expect(river.bends[1]).toMatchObject({ fromOther: 175_500, left: 124_500 });
    expect(river.balance).toBe(-124_500);
    expect(invoiceOutstandingAmount({ amount: 300_000, amount_remaining: 300_000, from_credit: river.credits.b })).toBe(124_500);
  });
  it('lets later money pay an older open invoice', () => {
    const river = riverOf({ invoices: [bill('a', 2025, 2, 100_000), bill('b', 2025, 3, 50_000, { status: 'paid', amount_paid: 150_000 })] });
    expect(river.balance).toBe(0);
    expect(river.credits).toEqual({ a: 100_000 });
  });
  it('never counts money twice when it was typed as a deposit on the next invoice', () => {
    const first = bill('a', 2025, 3, 100_000, { status: 'paid', amount_paid: 150_000 });
    expect(riverOf({ invoices: [first, bill('b', 2026, 1, 50_000, {}, 69, 50_000)] }).balance).toBe(-50_000);
    // A true new deposit is new money.
    expect(riverOf({ invoices: [bill('c', 2026, 1, 50_000, {}, 69, 50_000)] }).bends[0]).toMatchObject({ due: 100_000, got: 50_000, left: 50_000 });
  });
  it('reads Quincy as it was: a deposit and the rest', () => {
    const river = riverOf({ invoices: [bill('q', 2025, 2, 558_500, { status: 'paid', amount_paid: 558_500 }, 103, 523_000)] });
    expect(river.bends[0]).toMatchObject({ due: 1_081_500, got: 1_081_500, left: 0, seats: 103 });
  });
  it('leaves out cancelled invoices, drafts and family invoices', () => {
    expect(riverOf({ invoices: [bill('a', 2026, 1, 5, { status: 'cancelled' }), bill('b', 2026, 1, 5, { status: 'draft' }), bill('c', 2026, 1, 5, { portal_user_id: 'x' })] }).bends).toEqual([]);
  });
  it('uses the payment list only where the school has no invoice for the term', () => {
    const shares = new Map([['2026-1', { due: 156_000, online: 0 }], ['2025-3', { due: 99, online: 0 }]]);
    const river = riverOf({ invoices: [bill('a', 2025, 3, 1000)], shares });
    expect(river.bends.map((b) => b.due)).toEqual([1000, 156_000]);
  });
});

describe('a paid school invoice reaches the class', () => {
  const paid = riverOf({ invoices: [bill('a', 2026, 1, 1000, { status: 'paid', amount_paid: 1000 }, 2)] }).bends[0];
  it('marks every learner as paid by the school', () => {
    expect(isCovered(paid)).toBe(true);
    const people = lineUp({ members: kids, rows: [], terms, bend: paid }).classes[0].people;
    expect(people.map((p) => [p.state, p.bySchool])).toEqual([['paid', 'a'], ['paid', 'a']]);
    expect(people.some(owes)).toBe(false);
  });
  it('guesses nobody when the invoice was for fewer learners than are here', () => {
    const third = { ...kids[0], id: 'k3', name: 'Chi Udo' };
    expect(lineUp({ members: [...kids, third], rows: [], terms, bend: paid }).classes[0].people.every((p) => p.state === 'none')).toBe(true);
  });
  it('does not mark a learner nobody has checked for this term', () => {
    const page = lineUp({ members: [kids[0], { ...kids[1], unchecked: true }], rows: [], terms, bend: paid });
    expect(page.waiting.map((p) => p.state)).toEqual(['none']);
    expect(page.classes[0].people).toHaveLength(1);
  });
  it('waits while the invoice is open', () => {
    const open = riverOf({ invoices: [bill('a', 2026, 1, 1000, {}, 2)] }).bends[0];
    expect(lineUp({ members: kids, rows: [], terms, bend: open }).classes[0].people.every((p) => p.state === 'none')).toBe(true);
  });
});
