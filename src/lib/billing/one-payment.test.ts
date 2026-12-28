import { describe, expect, it } from 'vitest';
import { schoolWithSection } from './statement-html';
import { addUpSplits, onePaymentHtml, onePaymentTables, receivedFor, type SplitLine } from './one-payment';

const money = (n: number) => `₦${n.toLocaleString('en-NG')}`;
const line = (year: number, term: '1' | '2' | '3', section: string, count: number): SplitLine => {
  const balance = count * 15000, rillcod = Math.round(balance * 0.65), offices = balance - rillcod, sec = Math.round(offices * 0.02);
  return { year, term, section, count, amountPaid: count * 20000, facilities: count * 5000, balance, rillcod, offices, pct: 65, keep: 5000, shares: [{ role: 'SCHOOL', account: '', amount: offices - sec }, { role: 'Secretary', account: '215', amount: sec }] };
};
// Word of Faith: 37, 12 and 16 payments.
const wof = [line(2026, '1', 'Primary', 9), line(2026, '1', 'Secondary', 7), line(2025, '2', 'Primary', 26), line(2025, '2', 'Secondary', 11), line(2025, '3', 'Primary', 7), line(2025, '3', 'Secondary', 5)];
const bend = (term: string, due: number, left: number) => ({ term, name: term, due, got: due - left, fromOther: 0, left, spare: 0, seats: null, invoices: [] });

describe('three terms paid once', () => {
  it('adds every term and section up to the last naira', () => {
    const all = addUpSplits(wof);
    expect(all.terms.map((t) => t.name)).toEqual(['Second Term 2025/2026', 'Third Term 2025/2026', 'First Term 2026/2027']);
    expect(all.total).toMatchObject({ count: 65, amountPaid: 1_300_000, facilities: 325_000, balance: 975_000, rillcod: 633_750, offices: 341_250 });
    expect(all.total.rillcod + all.school).toBe(1_300_000);
    expect(all.offices.reduce((n, o) => n + o.total, 0)).toBe(341_250);
    expect(all.offices.find((o) => o.role === 'Secretary')?.account).toBe('215');
  });
  it('shows a share that was given to nobody', () => {
    const l = line(2025, '2', 'Primary', 4);
    expect(addUpSplits([{ ...l, shares: [] }]).offices).toEqual([expect.objectContaining({ role: 'Not given to an office yet', total: l.offices })]);
  });
  it('takes off what was received, only when the records count the same thing', () => {
    const river = { balance: 0, credits: {}, bends: [bend('2025-2', 360_750, 0), bend('2025-3', 117_000, 77_750), bend('2026-1', 156_000, 156_000)] };
    expect(receivedFor(river, wof)).toBe(400_000);
    expect(receivedFor(river, wof.filter((l) => l.section === 'Primary'))).toBeNull();
    expect(receivedFor(null, wof)).toBeNull();
  });
  it('prints the amount to pay once, and the parts of it', () => {
    const base = { schoolName: 'A & B', sections: 'All sections', lines: wof, banks: [{ bank_name: 'Bank', account_name: 'Rillcod', account_number: '0123' }], money, offices: true, signed: {} };
    const html = onePaymentHtml(base);
    for (const s of ['Pay Rillcod once', '₦633,750', '0123', 'A &amp; B', 'Second Term 2025/2026 together', '₦666,250']) expect(html).toContain(s);
    // 42 primary and 23 secondary payments, each with its own total.
    for (const s of ['Primary, all 3 terms', '₦409,500', 'Secondary, all 3 terms', '₦224,250']) expect(html).toContain(s);
    expect(onePaymentHtml({ ...base, received: 400_000 })).toContain('₦233,750');
    expect(onePaymentHtml({ ...base, received: 633_750 })).toContain('fully paid');
    const one = onePaymentHtml({ ...base, lines: wof.filter((l) => l.term === '3') });
    for (const s of ['SETTLEMENT SUMMARY', 'For Third Term 2025/2026', '₦117,000']) expect(one).toContain(s);
    expect(one).not.toContain('First Term');
    expect(onePaymentHtml({ ...base, offices: false })).not.toContain('SCHOOL’S PART');
  });
  it('gives the same figures for Word, Excel and PDF, with Junior and Senior apart', () => {
    const lines = [line(2025, '2', 'Primary', 26), line(2025, '2', 'JSS', 7), line(2025, '2', 'SSS', 4), line(2026, '1', 'JSS', 4), line(2026, '1', 'SSS', 3)];
    const [one, two] = onePaymentTables({ schoolName: 'A', sections: 'All sections', lines, money, offices: true });
    expect(one.body).toContainEqual(['All 2 terms', 'JSS', 11, 220_000, 55_000, 165_000, 107_250, 57_750]);
    expect(one.body).toContainEqual(['All 2 terms', 'SSS', 7, 140_000, 35_000, 105_000, 68_250, 36_750]);
    expect(one.body.at(-1)).toEqual(['All together', '', 44, 880_000, 220_000, 660_000, 429_000, 231_000]);
    for (const r of [...one.body, ...two.body]) expect(r).toHaveLength(r.length > 5 ? one.head.length : two.head.length);
    expect(two.body.at(-1)).toEqual(['School’s part in all', 379_250, 71_750, 451_000, '']);
    expect(onePaymentTables({ schoolName: 'A', sections: '', lines, money, offices: false })).toHaveLength(1);
  });
});

describe('the school’s name on a paper of one section', () => {
  it('says the section, and only when the paper is for one', () => {
    const name = 'Word of Faith Group of Schools';
    expect(schoolWithSection(name, 'Primary')).toBe('Word of Faith Group of Schools (Primary Section)');
    expect(schoolWithSection(name, 'secondary')).toBe('Word of Faith Group of Schools (Secondary Section)');
    expect(schoolWithSection(name, 'junior_secondary')).toBe('Word of Faith Group of Schools (Junior Secondary Section)');
    expect(schoolWithSection(name, 'All sections')).toBe(name);
    expect(schoolWithSection('Quincy (Primary Section)', 'primary')).toBe('Quincy (Primary Section)');
  });
});
