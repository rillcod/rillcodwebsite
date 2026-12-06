import { describe, expect, it } from 'vitest';
import { normalizePaymentDate, parseMoneyCell, parsePaymentUploadText } from './parse-payment-upload';

describe('parse-payment-upload', () => {
  it('normalizes ISO, DD/MM/YYYY, and month-name payment dates', () => {
    expect(normalizePaymentDate('2026-12-05')).toBe('2026-12-05');
    expect(normalizePaymentDate('05/12/2026')).toBe('2026-12-05');
    expect(normalizePaymentDate('5 Dec 2026')).toBe('2026-12-05');
    expect(normalizePaymentDate('Dec 5, 2026')).toBe('2026-12-05');
    expect(normalizePaymentDate('not-a-date')).toBe('');
  });

  it('parses currency formatted amounts safely', () => {
    expect(parseMoneyCell('₦15,000')).toBe(15000);
    expect(parseMoneyCell('NGN 22,500.50')).toBe(22500.5);
    expect(parseMoneyCell('05/12/2026')).toBeNull();
    expect(parseMoneyCell('WOF-041')).toBeNull();
  });

  it('parses CSV with headers in any column order and skips summary rows', () => {
    const csv = [
      'Date of Payment,Student Full Name,Class,Receipt No.,Amount (₦)',
      '05/12/2026,Adaeze Okafor,JSS 2,WOF-041,"₦15,000"',
      '06/12/2026,Chidi Eze,Basic 5,WOF-042,20000',
      'Grand Total,,,,35000',
    ].join('\n');

    const rows = parsePaymentUploadText(csv, { defaultAmount: 10000 });
    expect(rows).toEqual([
      {
        student_name: 'Adaeze Okafor',
        class_name: 'JSS 2',
        amount: 15000,
        receipt_no: 'WOF-041',
        payment_date: '2026-12-05',
      },
      {
        student_name: 'Chidi Eze',
        class_name: 'Basic 5',
        amount: 20000,
        receipt_no: 'WOF-042',
        payment_date: '2026-12-06',
      },
    ]);
  });

  it('infers fields from headerless lines and multi-space PDF rows', () => {
    const text = [
      '1.  Tunde Adeyemi    SS 1    ₦18,500    RCP-101    04/12/2026',
      '2.  Ngozi Obi    Primary 4    15000    RCP-102    05/12/2026',
    ].join('\n');

    const rows = parsePaymentUploadText(text, { defaultAmount: 15000 });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      student_name: 'Tunde Adeyemi',
      class_name: 'SS 1',
      amount: 18500,
      receipt_no: 'RCP-101',
      payment_date: '2026-12-04',
    });
    expect(rows[1]).toMatchObject({
      student_name: 'Ngozi Obi',
      class_name: 'Primary 4',
      amount: 15000,
      receipt_no: 'RCP-102',
      payment_date: '2026-12-05',
    });
  });
});
