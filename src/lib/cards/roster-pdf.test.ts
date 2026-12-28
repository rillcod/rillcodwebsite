import { describe, expect, it } from 'vitest';
import { buildStudentRosterRows, downloadStudentRosterPdf } from './exportRoster';

describe('RC roster print ordering', () => {
  it('lists by class and then by name, whatever the section', () => {
    const rows = buildStudentRosterRows([
      { id: '11111111-1111-4111-8111-111111111111', name: 'Zoe', gradeLevel: 'Primary 2', sectionClass: 'Section 1' },
      { id: '22222222-2222-4222-8222-222222222222', name: 'Ada', gradeLevel: 'Primary 2', sectionClass: 'Section 2' },
    ]);
    expect(rows.map((r) => r.name)).toEqual(['Ada', 'Zoe']);
  });
  it.skipIf(!process.env.PDF_VISUAL_QA)('can generate a complete multi-class PDF with long names', async () => {
    const { mkdirSync } = await import('node:fs');
    mkdirSync('tmp/pdfs', { recursive: true });
    const rows = buildStudentRosterRows(Array.from({ length: 95 }, (_, i) => ({
      id: `${String(i + 1).padStart(8, '0')}-1111-4111-8111-111111111111`,
      name: `Student ${String(i + 1).padStart(3, '0')} Alexandra Chiamaka Long-Family-Name`,
      gradeLevel: i < 48 ? 'Primary 2' : i < 80 ? 'Primary 3' : 'Primary 4', sectionClass: i < 20 ? 'KTS · Robotics · Section 1' : 'KTS · Robotics · Section 2',
    })));
    expect(await downloadStudentRosterPdf(rows, { title: 'Regila School', subtitle: 'First Term 2026/2027', filename: 'tmp/pdfs/roster-preview.pdf', orgName: 'Rillcod Technologies', mode: 'save' })).toBe(true);
  });
});
