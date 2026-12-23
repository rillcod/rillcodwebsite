// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { deriveDocCoverage, findDuplicateDocs, registerRole } from './doc-coverage';
import { buildDocumentSet, readTermBuckets, setDocumentsToSave, type SetSource } from './document-set';

const row = (uid: string, full_name: string, class_label: string, amount: number, receipt_no: string) =>
  ({ uid, student_id: null, full_name, class_label, amount, receipt_no, payment_date: '2026-05-05', on_system: false });
const src: SetSource = {
  schoolId: 's1', schoolName: 'Word of Faith', academicYear: '2025', terms: ['2', '3'], section: 'secondary',
  currency: 'NGN', preparedBy: 'Finance', logoSrc: '', bankAccounts: [],
};
const count = (html: string, text: string) => html.split(text).length - 1;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('rillcod_manual_collection_sheet_s1_2025_T2', JSON.stringify([row('a', 'Ada Obi', 'JSS 1', 20000, '11'), row('b', 'Musa Ali', 'Basic 2', 15000, '12')]));
  localStorage.setItem('rillcod_manual_collection_sheet_s1_2025_T3', JSON.stringify([row('c', 'Efe Osa', 'SS 2', 25000, '13')]));
});

describe('SBS + CS + settlement together', () => {
  it('prints the learner list once, from the chosen section only', () => {
    const html = buildDocumentSet('Set', src, readTermBuckets(src), { statement: true, schedule: true }, '<html><body><p>DOC ONE</p></body></html>');
    expect(count(html, 'Ada Obi')).toBe(1);
    expect(html).not.toContain('Musa Ali');
    expect(html).toContain('DOC ONE');
  });

  it('adds a consolidated total only when there is more than one term to add up', () => {
    const buckets = readTermBuckets(src);
    const sbs = (b: typeof buckets) => buildDocumentSet('Set', src, b, { statement: true, schedule: false }, null).toLowerCase();
    expect(sbs(buckets)).toContain('consolidated total');
    expect(sbs(buckets.slice(0, 1))).not.toContain('consolidated total');
    expect(sbs(buckets.slice(0, 1))).toContain('section summary');
  });

  it('saves one full SBS and one CS per term, keeping every section in the list behind them', () => {
    const papers = setDocumentsToSave(src, readTermBuckets(src), { statement: true, schedule: true });
    expect(papers.map((p) => [p.termNumber, p.role, p.amount])).toEqual([
      ['2', 'statement', 20000], ['2', 'schedule', 20000], ['3', 'statement', 25000], ['3', 'schedule', 25000],
    ]);
    expect(new Set(papers.map((p) => p.ref)).size).toBe(4);
    for (const p of papers) expect(registerRole(p.ref)).toBe(p.role);
    expect(papers[0].html).toContain('Ada Obi');
    expect(papers[0].entries).toHaveLength(2);
  });

  it('never treats an SBS as a copy of a CS, or Junior as a copy of Senior', () => {
    const doc = (doc_ref: string) => ({
      id: doc_ref, ref: doc_ref, schoolId: 's1', savedAt: '2026-01-01', archived: false,
      coverage: deriveDocCoverage({ doc_ref, metadata: { variant: 'manual_sheet', coverage: { section: 'all', periods: ['2025-T3'] } } }),
    });
    expect(findDuplicateDocs(['WF-25T3-SEC-STMT', 'WF-25T3-SEC-COLL', 'WF-25T3-JNR-STMT', 'WF-25T3-SNR-STMT'].map(doc)).size).toBe(0);
  });
});
