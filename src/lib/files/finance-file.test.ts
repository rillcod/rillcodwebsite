import { describe, expect, it } from 'vitest';
import { prepareFinanceFilePayload } from './extract-document-text';
import { parsePaymentUpload } from '@/lib/finance/parse-payment-upload';

/** A minimal uncompressed ZIP, enough to stand in for an Office file. */
function zip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const local: number[] = [];
  const central: number[] = [];
  const u16 = (n: number) => [n & 255, (n >> 8) & 255];
  const u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)];
  for (const [name, body] of Object.entries(files)) {
    const n = [...enc.encode(name)];
    const d = [...enc.encode(body)];
    const at = local.length;
    const sizes = [...u32(0), ...u32(d.length), ...u32(d.length), ...u16(n.length), ...u16(0)];
    local.push(...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u32(0), ...sizes, ...n, ...d);
    central.push(...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u32(0), ...sizes, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(at), ...n);
  }
  const count = Object.keys(files).length;
  return new Uint8Array([...local, ...central, ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(count), ...u16(count), ...u32(central.length), ...u32(local.length), ...u16(0)]);
}
const t = (ref: string, v: string) => `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;

const workbook = zip({
  'xl/workbook.xml': '<workbook><sheets><sheet name="2nd Term" sheetId="2" r:id="rId2"/><sheet name="Old" state="hidden" sheetId="3" r:id="rId3"/><sheet name="1st Term" sheetId="1" r:id="rId1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Target="worksheets/sheet3.xml"/></Relationships>',
  'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="165" formatCode="[Red]#,##0"/><numFmt numFmtId="166" formatCode="dd/mm/yyyy"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="165"/><xf numFmtId="166"/></cellXfs></styleSheet>',
  'xl/worksheets/sheet1.xml': `<sheetData><row r="1">${t('A1', 'Name')}${t('B1', 'Class')}${t('C1', 'Amount')}${t('D1', 'Receipt')}${t('E1', 'Date')}</row><row r="2" s="1"/><row r="3">${t('A3', 'Ada Obi')}<c r="B3" s="1"/><c r="C3" s="1"><v>20000</v></c><c r="D3"><v>45999</v></c><c r="E3" s="2"><v>46000</v></c></row></sheetData>`,
  'xl/worksheets/sheet2.xml': `<sheetData><row r="1">${t('A1', 'Name')}${t('B1', 'Class')}</row><row r="2">${t('A2', 'Musa Ali')}${t('B2', 'JSS 1')}</row></sheetData>`,
  'xl/worksheets/sheet3.xml': `<sheetData><row r="1">${t('A1', 'Name')}${t('B1', 'Class')}</row><row r="2">${t('A2', 'Old Learner')}${t('B2', 'JSS 1')}</row></sheetData>`,
});

describe('opening finance files', () => {
  it('keeps Excel columns in place past blank cells, reads dates, and matches sheets to their names', async () => {
    for (const name of ['fees.xlsx', 'fees.xls']) {
      const { text } = await prepareFinanceFilePayload(new File([workbook], name));
      expect(parsePaymentUpload(text).rows).toEqual([
        { student_name: 'Musa Ali', class_name: 'JSS 1', amount: 0, receipt_no: '', payment_date: '', term_hint: '2' },
        { student_name: 'Ada Obi', class_name: '', amount: 20000, receipt_no: '45999', payment_date: '2025-12-09', term_hint: '1' },
      ]);
    }
  });

  it('keeps Word table columns in place past blank cells', async () => {
    const cell = (v: string) => `<w:tc><w:p>${v ? `<w:r><w:t>${v}</w:t></w:r>` : ''}</w:p></w:tc>`;
    const row = (...v: string[]) => `<w:tr>${v.map(cell).join('')}</w:tr>`;
    const doc = zip({ 'word/document.xml': `<w:document><w:body><w:tbl>${row('Name', 'Class', 'Amount', 'Receipt')}${row('Ada Obi', '', '', '0142')}</w:tbl></w:body></w:document>` });
    const { text } = await prepareFinanceFilePayload(new File([doc], 'fees.docx'));
    expect(parsePaymentUpload(text).rows).toMatchObject([{ student_name: 'Ada Obi', class_name: '', amount: 0, receipt_no: '0142' }]);
  });

  it('explains the old Excel format instead of reading nonsense, and reads web tables named .xls', async () => {
    await expect(prepareFinanceFilePayload(new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1])], 'old.xls'))).rejects.toThrow('.xlsx');
    const html = '<table><tr><th>Name</th><th>Class</th><th>Amount</th></tr><tr><td>Ada Obi</td><td>Basic 1</td><td>20,000</td></tr></table>';
    const { text } = await prepareFinanceFilePayload(new File([html], 'web.xls'));
    expect(parsePaymentUpload(text).rows).toMatchObject([{ student_name: 'Ada Obi', class_name: 'Basic 1', amount: 20000 }]);
  });
});
