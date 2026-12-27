// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { deleteList, listKey, narrowLists, portalPayments, savedLists, tidyList, usualPaymentDate, writeList, type PortalLearner } from './learner-list';

const row = (full_name: string, class_label = 'Basic 2', receipt_no = '', extra = {}) => ({ uid: full_name + receipt_no, student_id: null as string | null, full_name, class_label, amount: 20000, receipt_no, payment_date: '', on_system: false, ...extra });
const kid = (id: string, full_name: string, extra: Partial<PortalLearner> = {}): PortalLearner => ({ id, portal_user_id: id, full_name, grade: 'Basic 2', section_class: null, ...extra });

describe('the learner list', () => {
  beforeEach(() => localStorage.clear());

  it('finds every saved term of one school only, oldest first', () => {
    writeList('s1', '2026', '1', [row('Ada Obi')]);
    writeList('s1', '2025', '3', [row('Musa Ali'), row('Efe Osa', 'JSS 1')]);
    writeList('s1', '2025', '2', []);
    writeList('s2', '2026', '1', [row('Other School')]);
    expect(savedLists('s1').map((l) => [l.label, l.rows.length, l.totalAmount])).toEqual([['2025/2026 · 3rd Term', 2, 40000], ['2026/2027 · 1st Term', 1, 20000]]);
    expect(narrowLists(savedLists('s1'), 'secondary').map((l) => l.rows.map((r) => r.full_name))).toEqual([['Efe Osa']]);
    expect(narrowLists(savedLists('s1'), 'all', 'ada')).toHaveLength(1);
    deleteList('s1', '2026', '1');
    expect(localStorage.getItem(listKey('s1', '2026', '1'))).toBeNull();
  });

  it('gives today only to a list of the present term', () => {
    expect(usualPaymentDate('2026', '1', '2026-12-27')).toBe('2026-12-27');
    expect(usualPaymentDate('2025', '3', '2026-12-27')).toBe('');
  });

  it('brings in portal payments once, and never changes a receipt already written', () => {
    const paid = { existing_receipt_no: 'R9', existing_amount: 15000, existing_paid_on: '2026-10-01' };
    const portal = [kid('a', 'Ada Obi', paid), kid('b', 'Bola Ade', { ...paid, existing_receipt_no: 'R10' }), kid('c', 'Not Paid')];
    const first = portalPayments([row('OBI Ada'), row('Bola Ade', 'Basic 2', 'OWN')], portal, () => 0);
    expect(first).toMatchObject({ added: 0, filled: 1 });
    expect(first.rows.map((r) => r.receipt_no)).toEqual(['R9', 'OWN']);
    expect(portalPayments([], portal, () => 0)).toMatchObject({ added: 2, filled: 0 });
    expect(portalPayments(first.rows, portal, () => 0)).toMatchObject({ added: 0, filled: 0 });
  });

  it('tidies names, joins accounts, drops exact repeats, and leaves two learners with one name alone', () => {
    const out = tidyList([row('ada obi', 'basic 2', '1'), row('Obi Ada', 'Basic 2', '1'), row('Same Name')], [kid('a', 'Ada Obi'), kid('x', 'Same Name'), kid('y', 'Same Name')], (d) => d);
    expect(out).toMatchObject({ removed: 1, linked: 2 });
    expect(out.rows.map((r) => [r.full_name, r.student_id])).toEqual([['Ada Obi', 'a'], ['Same Name', null]]);
  });
});
