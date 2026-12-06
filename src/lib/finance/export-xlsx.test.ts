import { describe, expect, it } from 'vitest';
import { buildXlsxBytes } from './export-xlsx';

describe('export-xlsx', () => {
  it('builds a valid ZIP/OpenXML multi-sheet .xlsx binary', () => {
    const bytes = buildXlsxBytes([
      {
        name: 'Payments',
        title: 'Fee Collection Schedule',
        subtitle: 'Word of Faith · First Term 2026/2027',
        headers: ['#', 'Student Full Name', 'Class', 'Amount (₦)', 'Receipt No.', 'Date of Payment'],
        rows: [
          [1, 'Adaeze Okafor', 'JSS 2', 15000, 'WOF-041', '2026-12-05'],
          [2, 'Chidi Eze', 'Basic 5', 20000, 'WOF-042', '2026-12-06'],
        ],
        totalsRow: ['', 'GRAND TOTAL (2 Students)', '', 35000, '', ''],
      },
      {
        name: 'Class Summary',
        headers: ['Class', 'Students', 'Gross Total'],
        rows: [
          ['Basic 5', 1, 20000],
          ['JSS 2', 1, 15000],
        ],
        totalsRow: ['GRAND TOTAL', 2, 35000],
      },
    ]);

    // Standard ZIP magic header "PK\x03\x04"
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);

    // Verify required OpenXML parts & content are present in the stored ZIP
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain('[Content_Types].xml');
    expect(text).toContain('xl/workbook.xml');
    expect(text).toContain('xl/worksheets/sheet1.xml');
    expect(text).toContain('xl/worksheets/sheet2.xml');
    expect(text).toContain('Adaeze Okafor');
    expect(text).toContain('2026-12-05');
    expect(text).toContain('GRAND TOTAL');
  });
});
