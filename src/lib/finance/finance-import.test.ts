import { describe, expect, it } from 'vitest';
import { normalizePaymentDate, parseMoneyCell, parsePaymentUpload, readSessionFromText, readTermFromText } from './parse-payment-upload';
import { addMissingRows, rowsFromAi, rowsFromText, splitForAi, type ExtractContext } from './extract-finance-rows';
import { mergeRegisterRows } from './merge-register';

const ctx: ExtractContext = { fileName: 'list.xlsx', defaultYear: '2025', defaultTerm: '1', forcedTerm: null, defaultRate: 0 };
const tsv = (...rows: string[][]) => rows.map((r) => r.join('\t')).join('\n');

describe('reading payment lists', () => {
  it('joins surname, first name and other names, and keeps columns when the S/N is blank', () => {
    const { rows } = parsePaymentUpload(tsv(
      ['S/N', 'Surname', 'First Name', 'Other Names', 'Class', 'Amount Paid', 'Balance', 'Receipt No', 'Date Paid'],
      ['1', 'OKAFOR', 'Ada', 'Grace', 'JSS 1', '12300', '7700', '0142', '05/12/2025'],
      ['', 'BELLO', 'Musa', '', 'J.S.S 2', 'N20,000', '0', '0143', '5th Dec 2025'],
    ));
    expect(rows).toEqual([
      { student_name: 'OKAFOR Ada Grace', class_name: 'JSS 1', amount: 12300, receipt_no: '0142', payment_date: '2025-12-05' },
      { student_name: 'BELLO Musa', class_name: 'J.S.S 2', amount: 20000, receipt_no: '0143', payment_date: '2025-12-05' },
    ]);
  });

  it('does not take the parent, admission number or receipt date for something else', () => {
    const { rows } = parsePaymentUpload(tsv(
      ['Student ID', 'Parent Name', 'Student Name', 'Student Class', 'Receipt Date', 'Receipt No', 'Amount'],
      ['ST-9', 'Mr Eze', 'Chidi Eze', 'Basic 4', '46000', 'R-7', '20000'],
    ));
    expect(rows[0]).toMatchObject({ student_name: 'Chidi Eze', class_name: 'Basic 4', receipt_no: 'R-7', amount: 20000, payment_date: '2025-12-09' });
  });

  it('follows sheet, term and class headings down the list', () => {
    const { rows } = parsePaymentUpload([
      '[Sheet: 2nd Term 2025-2026]',
      'Name\tAmount\tReceipt',
      'JSS 1\t\t',
      'Ada Obi\t20000\t11',
      'Class: Basic 5\t\t',
      'Musa Ali\t20000\t12',
      '',
      '[Sheet: SS 2]',
      'Name\tAmount\tReceipt',
      'Efe Osa\t20000\t13',
    ].join('\n'));
    expect(rows.map((r) => [r.student_name, r.class_name, r.term_hint, r.session_hint])).toEqual([
      ['Ada Obi', 'JSS 1', '2', '2025'],
      ['Musa Ali', 'Basic 5', '2', '2025'],
      ['Efe Osa', 'SS 2', undefined, '2025'],
    ]);
  });

  it('keeps the header when a term heading comes after it, and carries on after a summary', () => {
    const { rows } = parsePaymentUpload([
      'Name\tClass\tAmount', 'FIRST TERM', 'Ada Obi\tBasic 1\t20000',
      'CLASS-BY-CLASS SUMMARY', 'Basic 1\t1\t20000',
      'SECOND TERM', 'Musa Ali\tBasic 2\t20000',
    ].join('\n'));
    expect(rows.map((r) => [r.student_name, r.term_hint])).toEqual([['Ada Obi', '1'], ['Musa Ali', '2']]);
  });

  it('reads semicolon files and CSV money saved without quotes', () => {
    expect(parsePaymentUpload('Name;Class;Amount\nAda Obi;Basic 1;20000').rows[0]).toMatchObject({ student_name: 'Ada Obi', amount: 20000 });
    expect(parsePaymentUpload('Name,Class,Amount,Receipt\nAda Obi,Basic 1,₦20,000,142').rows[0])
      .toMatchObject({ student_name: 'Ada Obi', amount: 20000, receipt_no: '142' });
  });

  it('reads messages with no class, and never uses a word as a receipt number', () => {
    const { rows } = parsePaymentUpload('1. John Doe 20k\n2. Mary Ann Eze Basic 4 N20,000 Paid\nKelvin Osas - 20,000 - 0045');
    expect(rows).toMatchObject([
      { student_name: 'John Doe', amount: 20000, class_name: '', receipt_no: '' },
      { student_name: 'Mary Ann Eze', class_name: 'Basic 4', amount: 20000, receipt_no: '' },
      { student_name: 'Kelvin Osas', amount: 20000, receipt_no: '0045' },
    ]);
  });

  it('does not give the last learner of one class the heading of the next', () => {
    const { rows } = parsePaymentUpload('JSS 1\n1 Ada Obi 20,000 11\n2 Musa Ali 0012\nJSS 2\n1 Efe Osa 20,000 13');
    expect(rows.map((r) => [r.student_name, r.class_name])).toEqual([['Ada Obi', 'JSS 1'], ['Musa Ali', 'JSS 1'], ['Efe Osa', 'JSS 2']]);
  });

  it('reports lines it could not read', () => {
    const { rows, unread } = parsePaymentUpload('Name\tClass\tAmount\tReceipt\nAda Obi\tBasic 1\t20000\t1\n\tBasic 2\t20000\t2');
    expect(rows).toHaveLength(1);
    expect(unread).toEqual(['Basic 2 · 20000 · 2']);
  });
});

describe('dates, money, terms and sessions', () => {
  it('reads the ways people write dates', () => {
    expect(normalizePaymentDate('5-Dec-25')).toBe('2025-12-05');
    expect(normalizePaymentDate('Fri, 05.12.2025')).toBe('2025-12-05');
    expect(normalizePaymentDate('2025-12-05 00:00:00')).toBe('2025-12-05');
    expect(normalizePaymentDate('12/25/2025')).toBe('2025-12-25');
    expect(normalizePaymentDate('31/02/2026')).toBe('');
    expect(normalizePaymentDate('15 Jan 202', '2025', true)).toBe('2026-01-15');
  });
  it('reads money', () => {
    expect([parseMoneyCell('N20,000'), parseMoneyCell('=N=20,000'), parseMoneyCell('20k'), parseMoneyCell('20,000/='), parseMoneyCell('NIL')])
      .toEqual([20000, 20000, 20000, 20000, null]);
  });
  it('reads one term, and refuses to guess between two', () => {
    expect(readTermFromText('WOF_2nd_Term_list.pdf')).toBe('2');
    expect(readTermFromText('2nd & 3rd Term')).toBeNull();
    expect(readSessionFromText('Session 2025/26')).toBe('2025');
    expect(readSessionFromText('paid 2025-12')).toBeNull();
  });
});

describe('building rows', () => {
  it('marks a filled-in fee, and leaves a learner with no sign of payment at zero', () => {
    const { rows } = rowsFromText('Name\tClass\tAmount\tReceipt\nAda\tBasic 1\t20000\t1\nMusa\tBasic 1\t\t2\nEfe\tBasic 1\t\t', ctx);
    expect(rows.map((r) => [r.amount, r.flags])).toEqual([[20000, undefined], [20000, ['fee_guessed']], [0, undefined]]);
  });
  it('keeps every complete row of a cut-off AI answer and lets the class decide the section', () => {
    const out = rowsFromAi('{"rows":[{"student_name":"Ada Obi","class_label":"JSS 1","section":"primary","amount":12300,"receipt_no":"7"},{"student_name":"Mus', ctx);
    expect(out.cutShort).toBe(true);
    expect(out.rows).toMatchObject([{ student_name: 'Ada Obi', section: 'junior_secondary', amount: 12300, receipt_no: '7', term_number: '1' }]);
  });
  it('adds only what was missed', () => {
    const [a] = rowsFromText('Name\tClass\tAmount\tReceipt\nAda Obi\tBasic 1\t20000\t1', ctx).rows;
    expect(addMissingRows([a], [{ ...a, student_name: 'Obi Ada' }, { ...a, receipt_no: '2' }])).toHaveLength(2);
  });
  it('splits long text without losing a line', () => {
    const text = Array.from({ length: 900 }, (_, i) => `learner number ${i}`).join('\n');
    const all = splitForAi(text).join('\n');
    for (const i of [0, 450, 899]) expect(all).toContain(`learner number ${i}`);
  });
});

describe('saving into a learner list', () => {
  const row = (student_name: string, class_label: string, receipt_no = '', amount = 20000) => ({ student_name, class_label, receipt_no, amount, payment_date: '' });
  let n = 0;
  const uid = () => `u${n++}`;

  it('keeps two receipts of the same name as two payments', () => {
    const out = mergeRegisterRows([], [row('Ada Obi', 'JSS 1', '1'), row('Ada Obi', 'JSS 1', '2'), row('Obi Ada', 'JSS 1', '2')], uid);
    expect(out).toMatchObject({ added: 2, repeated: 1 });
    expect(out.rows.map((r) => r.receipt_no)).toEqual(['1', '2']);
  });
  it('fills a missing receipt, keeps the learner link and never invents a class', () => {
    const saved = mergeRegisterRows([], [{ ...row('Ada Obi', 'JSS 1A'), student_id: 's1', on_system: true }], uid).rows;
    const out = mergeRegisterRows(saved, [row('ADA OBI', 'JSS 1', '9', 0), row('Musa Ali', '')], uid);
    expect(out).toMatchObject({ added: 1, updated: 1 });
    expect(out.rows.find((r) => r.full_name === 'Ada Obi')).toMatchObject({ receipt_no: '9', amount: 20000, student_id: 's1' });
    expect(out.rows.find((r) => r.full_name === 'Musa Ali')?.class_label).toBe('');
  });
  it('keeps two learners of the same name in different classes', () => {
    expect(mergeRegisterRows([], [row('Ada Obi', 'Basic 2'), row('Ada Obi', 'JSS 2')], uid).rows).toHaveLength(2);
  });
});
