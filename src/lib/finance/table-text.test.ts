import { describe, expect, it } from 'vitest';
import { rowsFromAi, rowsFromText, type ExtractContext } from './extract-finance-rows';

const ctx: ExtractContext = { fileName: 'list.docx', defaultYear: '2026', defaultTerm: '1', forcedTerm: null, defaultRate: 0 };
const read = (text: string, more: Partial<ExtractContext> = {}) => {
  const { rows, unread } = rowsFromText(text, { ...ctx, ...more });
  expect(unread).toEqual([]);
  return rows.map((row) => [row.student_name, row.class_label, row.term_number, row.amount, row.receipt_no, row.flags?.join() ?? ''].join('|'));
};

describe('billing lists are read without marks, tags or mixed columns', () => {
  it('takes markdown marks off without losing the money', () => {
    expect(read('**FIRST TERM**\n\n| # | **Name** | Class | Amount | Receipt |\n|:--|:-:|---|--:|---|\n| 1 | **Ada Obi** | JSS 1 | ₦15,000 | 00451 |\n| 2 | _Musa Bello_ | JSS 2 | `20,000` | RC_002 |\n| | **Total** | | **35,000** | |'))
      .toEqual(['Ada Obi|JSS 1|1|15000|00451|', 'Musa Bello|JSS 2|1|20000|RC_002|']);
  });
  it('keeps merged cells of a web or Word table in their own columns', () => {
    const table = '<table><tr><th rowspan=2>Name</th><th rowspan=2>Class</th><th colspan=2>First Term</th><th colspan=2>Second Term</th></tr><tr><th>Amount</th><th>Receipt</th><th>Amount</th><th>Receipt</th></tr>'
      + '<tr><td>Ada<br>Obi</td><td rowspan=2>JSS 1</td><td>15,000</td><td>451</td><td>-</td><td></td></tr><tr><td><p>Musa&nbsp;Bello</p></td><td>15,000</td><td>452</td><td>&#8358;16,000</td><td>600</td></tr></table>';
    expect(read(table)).toEqual(['Ada Obi|JSS 1|1|15000|451|', 'Musa Bello|JSS 1|1|15000|452|', 'Musa Bello|JSS 1|2|16000|600|']);
    expect(read(table, { forcedTerm: '2' })).toEqual(['Musa Bello|JSS 1|2|16000|600|']);
  });
  it('reads both sides of two lists on one page', () => {
    expect(read('S/N\tName\tAmount\tS/N\tName\tAmount\n\tJSS 1\t\t\tJSS 2\t\n1\tAda Obi\t15,000\t1\tEfe Osaro\t20,000\n2\tMusa Bello\t15,000\t\t\t'))
      .toEqual(['Ada Obi|JSS 1|1|15000||', 'Musa Bello|JSS 1|1|15000||', 'Efe Osaro|JSS 2|1|20000||']);
  });
  it('gives each term column its own payment, and lists who paid nothing once', () => {
    expect(read('Name\tClass\t1st Term\t2nd Term\t3rd Term\nAda Obi\tJSS 1\t15,000\t16,000\t\nMusa Bello\tJSS 2\t\t0\t-'))
      .toEqual(['Ada Obi|JSS 1|1|15000||', 'Musa Bello|JSS 2|1|0||', 'Ada Obi|JSS 1|2|16000||']);
  });
  it('never takes what is due for what was paid', () => {
    expect(read('| Name | Class | Amount | Amount |\n| | | Due | Paid |\n|---|---|---|---|\n| Ada Obi | JSS 1 | 20,000 | 15,000 |')).toEqual(['Ada Obi|JSS 1|1|15000||']);
    expect(read('Name\tClass\tAmount Due\nAda Obi\tJSS 1\t20,000')).toEqual(['Ada Obi|JSS 1|1|0||']);
  });
  it('cleans what the AI sends back and drops what is not a learner', () => {
    const { rows } = rowsFromAi(JSON.stringify({ rows: [{ student_name: '**Ada Obi**<br>', class_label: '`JSS 1`', amount: '₦15,000.00', receipt_no: '**00451**' }, { student_name: 'JSS 2', amount: 0 }, { student_name: '08031234567', amount: 15000 }] }), ctx);
    expect(rows.map((row) => [row.student_name, row.class_label, row.amount, row.receipt_no])).toEqual([['Ada Obi', 'JSS 1', 15000, '00451']]);
  });
});
