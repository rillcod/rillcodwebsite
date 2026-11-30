import { describe, expect, it } from 'vitest';
import {
  buildClassSummaryTableHtml,
  collectionGradeRank,
  extractParentGrade,
  groupBillingRowsByClass,
  matchesClassFilter,
  nextSequentialReceiptNo,
  normalizeCollectionClass,
} from './class-grouping';

describe('billing class-grouping intelligence', () => {
  it('normalizes shorthand Nigerian class names consistently', () => {
    expect(normalizeCollectionClass('js2')).toBe('JSS 2');
    expect(normalizeCollectionClass('jss 1a')).toBe('JSS 1A');
    expect(normalizeCollectionClass('pry 4')).toBe('Primary 4');
    expect(normalizeCollectionClass('basic5')).toBe('Basic 5');
    expect(normalizeCollectionClass('sss 1')).toBe('SS 1');
    expect(normalizeCollectionClass('nur 2')).toBe('Nursery 2');
  });

  it('orders classes in canonical school teaching order', () => {
    expect(collectionGradeRank('Nursery 2')).toBeLessThan(collectionGradeRank('Basic 1'));
    expect(collectionGradeRank('Basic 5')).toBeLessThan(collectionGradeRank('JSS 1'));
    expect(collectionGradeRank('JSS 3')).toBeLessThan(collectionGradeRank('SS 1'));
    expect(collectionGradeRank('SS 3')).toBeLessThan(collectionGradeRank('Unassigned'));
  });

  it('matches class filters across arms and shorthand forms', () => {
    expect(extractParentGrade('JSS 2A')).toBe('JSS 2');
    expect(matchesClassFilter('JSS 2A', 'JSS 2')).toBe(true);
    expect(matchesClassFilter('js2', 'JSS 2')).toBe(true);
    expect(matchesClassFilter('Basic 4', 'JSS 2')).toBe(false);
    expect(matchesClassFilter('Basic 4', '')).toBe(true);
  });

  it('auto-increments sequential receipt numbers preserving zero-padding', () => {
    expect(nextSequentialReceiptNo('WOF-041')).toBe('WOF-042');
    expect(nextSequentialReceiptNo('RCT/2026/009')).toBe('RCT/2026/010');
    expect(nextSequentialReceiptNo('105')).toBe('106');
    expect(nextSequentialReceiptNo('NO-DIGITS')).toBe('');
  });

  it('groups rows in teaching order with accurate per-class totals and renders summary HTML', () => {
    const groups = groupBillingRowsByClass(
      [
        { name: 'Zainab Bello', cls: 'jss 2', amount: 15000, rcpt: 'WOF-002', paid: true },
        { name: 'Chidi Eze', cls: 'basic 4', amount: 12000, rcpt: 'WOF-001', paid: true },
        { name: 'Adaeze Okafor', cls: 'Basic 4', amount: 12000, rcpt: '', paid: false },
      ],
      {
        getClass: (r) => r.cls,
        getName: (r) => r.name,
        getAmount: (r) => r.amount,
        isPaid: (r) => r.paid,
        hasReceipt: (r) => Boolean(r.rcpt),
      },
    );

    expect(groups.map((g) => g.classLabel)).toEqual(['Basic 4', 'JSS 2']);
    expect(groups[0].rows.map((r) => r.name)).toEqual(['Adaeze Okafor', 'Chidi Eze']);
    expect(groups[0].totalAmount).toBe(24000);
    expect(groups[0].paidCount).toBe(1);
    expect(groups[1].totalAmount).toBe(15000);

    const html = buildClassSummaryTableHtml(groups, {
      accentHex: '0f766e',
      fmtMoney: (n) => `₦${n.toLocaleString('en-NG')}`,
      mode: 'collection',
      showSplit: true,
      rillcodPct: 70,
    });
    expect(html).toContain('Class-by-Class Summary Breakdown');
    expect(html).toContain('Basic 4');
    expect(html).toContain('JSS 2');
    expect(html).toContain('Rillcod (70%)');
  });
});
