import { describe, expect, it } from 'vitest';
import { isWorkspaceKey, mergeRegisterRows, mergeWorkspacePayload, parseWorkspaceKey, sameWorkspacePayload, summarizeWorkspacePayload } from './workspace-keys';

const S = '11111111-2222-3333-4444-555555555555';

describe('finance workspace keys', () => {
  it('parses every shared record shape', () => {
    expect(parseWorkspaceKey(`rillcod_manual_collection_sheet_${S}_2025_T2`)).toMatchObject({
      kind: 'sbs_register', schoolId: S, academicYear: '2025', termNumber: '2',
    });
    expect(parseWorkspaceKey(`rillcod_manual_sheet_v1_${S}_2025_3`)).toMatchObject({ kind: 'sbs_register_legacy', termNumber: '3' });
    expect(parseWorkspaceKey(`rillcod_manual_sheet_pricing_${S}`)).toMatchObject({ kind: 'sbs_pricing', academicYear: null });
    expect(parseWorkspaceKey(`rillcod_special_settlement_template_${S}`)).toMatchObject({ kind: 'settlement_template' });
    expect(parseWorkspaceKey(`rillcod_special_settlement_${S}_2026_junior_secondary`)).toMatchObject({
      kind: 'settlement_config', academicYear: '2026', section: 'junior_secondary',
    });
    expect(parseWorkspaceKey(`rillcod_manual_receipts_${S}_2025_T1`)).toMatchObject({ kind: 'manual_receipts', termNumber: '1' });
  });

  it('rejects device-only preferences and malformed keys', () => {
    expect(isWorkspaceKey(`rillcod_sbs_view_prefs_${S}`)).toBe(false);
    expect(isWorkspaceKey('rillcod_ai_import_prefs')).toBe(false);
    expect(isWorkspaceKey('rillcod_special_settlement_default_2025_primary')).toBe(false);
    expect(isWorkspaceKey(`rillcod_manual_collection_sheet_${S}_2025_T4`)).toBe(false);
  });

  it('summarizes register rows and totals', () => {
    expect(summarizeWorkspacePayload('sbs_register', [{ amount: 1000 }, { amount: '2500' }, {}])).toEqual({ rowCount: 3, totalAmount: 3500 });
  });

  it('merges registers by uid without dropping either side', () => {
    const merged = mergeRegisterRows([{ uid: 'a', v: 1 }, { uid: 'b', v: 1 }], [{ uid: 'b', v: 2 }, { uid: 'c', v: 2 }]);
    expect(merged).toEqual([{ uid: 'a', v: 1 }, { uid: 'b', v: 1 }, { uid: 'c', v: 2 }]);
  });
});

describe('combining device and database copies', () => {
  it('does not duplicate the same payment imported on two devices', () => {
    const server = [{ uid: 's1', full_name: 'Ada Okafor', receipt_no: 'R1' }];
    const local = [
      { uid: 'l1', full_name: 'Okafor Ada', receipt_no: 'r1' },
      { uid: 'l2', full_name: 'Ada Okafor', receipt_no: '' },
      { uid: 'l3', full_name: 'Ada Okafor', receipt_no: 'R2' },
      { uid: 'l4', full_name: 'Bola Ade', receipt_no: '' },
    ];
    expect(mergeRegisterRows(server, local).map((r) => r.uid)).toEqual(['s1', 'l3', 'l4']);
  });

  it('keeps receipts from both sides and lets the database win for settings', () => {
    expect(mergeWorkspacePayload('manual_receipts', { a: 1 }, { a: 2, b: 3 })).toEqual({ a: 1, b: 3 });
    expect(mergeWorkspacePayload('sbs_pricing', { unitPrice: '5' }, { unitPrice: '9' })).toEqual({ unitPrice: '5' });
  });

  it('ignores key order and the settlement link timestamp', () => {
    expect(sameWorkspacePayload({ a: 1, b: { linkedAt: 'x', c: 2 } }, { b: { c: 2, linkedAt: 'y' }, a: 1 })).toBe(true);
    expect(sameWorkspacePayload([{ a: 1 }], [{ a: 2 }])).toBe(false);
  });
});
