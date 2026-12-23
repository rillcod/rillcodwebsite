import { describe, expect, it } from 'vitest';
import { deriveDocCoverage, findDuplicateDocs, type CoverageDoc } from './doc-coverage';

const settlement = (ref: string, section: string, terms: string[], scopeMode = terms.length > 1 ? 'full_session' : 'single_term') => ({
  doc_ref: ref,
  metadata: {
    variant: 'settlement_pack',
    academic_year: '2025',
    term_number: '1', // the page term — wrong for multi-term packs; must be ignored
    entry_snapshot: { settlementConfig: { section, includedTerms: terms, scopeMode, activeTerm: terms[0] } },
  },
});

function doc(id: string, row: ReturnType<typeof settlement>, savedAt: string, archived = false): CoverageDoc {
  return { id, ref: row.doc_ref, schoolId: 'S', savedAt, archived, coverage: deriveDocCoverage(row) };
}

describe('finance document coverage', () => {
  it('reads settlement coverage from the saved config, not the page term', () => {
    expect(deriveDocCoverage(settlement('WOFG-25-PRI-T2T3', 'primary', ['2', '3']))).toEqual({
      variant: 'settlement_pack', section: 'primary', periods: ['2025-T2', '2025-T3'],
    });
  });

  it('archives a combined pack once each of its terms has its own document (live Word of Faith case)', () => {
    const dupes = findDuplicateDocs([
      doc('t2t3', settlement('WOFG-25-PRI-T2T3', 'primary', ['2', '3']), '2026-12-15T11:08:11Z'),
      doc('t2', settlement('WOFG-25-PRI-T2', 'primary', ['2']), '2026-12-15T16:30:10Z'),
      doc('t3', settlement('WOFG-25-PRI-T3', 'primary', ['3']), '2026-12-15T16:34:51Z'),
      doc('s2', settlement('WOFG-25-SEC-T2', 'secondary', ['2']), '2026-12-15T16:22:54Z'),
    ]);
    expect([...dupes.keys()]).toEqual(['t2t3']);
    expect(dupes.get('t2t3')).toEqual(['WOFG-25-PRI-T2', 'WOFG-25-PRI-T3']);
  });

  it('keeps a combined pack that is the only copy of some term', () => {
    const dupes = findDuplicateDocs([
      doc('t2t3', settlement('X-25-PRI-T2T3', 'primary', ['2', '3']), '2026-12-15T11:00:00Z'),
      doc('t2', settlement('X-25-PRI-T2', 'primary', ['2']), '2026-12-15T12:00:00Z'),
    ]);
    expect(dupes.size).toBe(0);
  });

  it('keeps only the newest copy of the same term and section', () => {
    const dupes = findDuplicateDocs([
      doc('old', settlement('A-25-PRI-T1', 'primary', ['1']), '2026-12-01T00:00:00Z'),
      doc('new', settlement('B-25-PRI-T1', 'primary', ['1']), '2026-12-02T00:00:00Z'),
      doc('gone', settlement('C-25-PRI-T1', 'primary', ['1']), '2026-12-03T00:00:00Z', true),
    ]);
    expect([...dupes.entries()]).toEqual([['old', ['B-25-PRI-T1']]]);
  });

  it('never deduplicates SBS master registers whose term split is unknown', () => {
    const c = deriveDocCoverage({ doc_ref: 'WF-ALL-STMT', term_label: 'Master Register (3 Terms)', metadata: { variant: 'manual_sheet' } });
    expect(c?.periods).toEqual([]);
  });
});
