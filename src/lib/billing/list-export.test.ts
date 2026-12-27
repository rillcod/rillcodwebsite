import { describe, expect, it } from 'vitest';
import { listMessage, listPages, listWorkbook, type ListExport } from './list-export';

const r = (full_name: string, class_label: string, amount: number, receipt_no = '') => ({ uid: full_name, student_id: null, full_name, class_label, amount, receipt_no, payment_date: '2026-10-02', on_system: false });
const list = (year: string, term: '1' | '3', rows: ReturnType<typeof r>[]) => ({ key: `${year}|${term}`, year, term, label: `${year}/${Number(year) + 1} · Term ${term}`, rows, totalAmount: rows.reduce((n, x) => n + x.amount, 0) });
const x: ListExport = { schoolName: 'Word of Faith', part: 'Primary', currency: 'NGN', preparedBy: 'Office', split: { show: true, rillcodPct: 70 }, lists: [list('2025', '3', [r('Ada Obi', 'Basic 1', 20000, 'A1')]), list('2026', '1', [r('Musa Ali', 'Basic 2', 10000)])] };

describe('the learner list as a file', () => {
  it('has the same totals in Excel, on paper and in the message', () => {
    const book = listWorkbook(x);
    expect(book.map((s) => s.name)).toEqual(['2025-2026 · Term 3', '2026-2027 · Term 1', 'By class']);
    expect(book[2].totalsRow).toEqual(['TOTAL', 2, 30000, 9000, 21000]);
    const paper = JSON.stringify(listPages(x));
    for (const text of ['₦30,000', '₦21,000', '₦9,000', '1 of 2', 'Ada Obi', 'Musa Ali']) expect(paper).toContain(text);
    expect(listMessage(x)).toContain('2 learners, ₦30,000');
    expect(listMessage(x)).toContain('1. Ada Obi, Basic 1, ₦20,000, receipt A1');
  });
  it('leaves the split out when it is off', () => {
    const plain = { ...x, split: { show: false, rillcodPct: 70 } };
    expect(JSON.stringify([listWorkbook(plain), listPages(plain), listMessage(plain)])).not.toContain('Rillcod (');
  });
});
