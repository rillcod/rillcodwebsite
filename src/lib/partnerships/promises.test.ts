import { describe, expect, it } from 'vitest';
import { AUTHORED_NARRATIVE } from './proposal-narrative';
import { getPublishedProgression } from './curriculum';
import { OUTREACH_ANGLES, outreachPlainText } from './outreach-copy';
import { PARTNERSHIP_OFFERS } from './offers';
import { FIRST_TERM_DEPOSIT_PERCENT, startingMoney } from './promises';
import { schoolUpside } from './proposal-sections';
import { buildPartnershipProposalHTML, type ProposalInput } from './templates/proposal-html';

const money = (n: number) => `₦${n.toLocaleString('en-NG')}`;
const proposal = (over: Partial<ProposalInput> = {}) =>
  buildPartnershipProposalHTML({
    school: { name: 'Grange School', city: 'Benin City' },
    curriculum: null,
    reference: 'RC-PROP-1',
    dateLabel: '4 January 2027',
    scopeToOffer: 'B1',
    offers: PARTNERSHIP_OFFERS.map((o) => (o.code === 'B1' ? { ...o, priceFrom: 12000, priceTo: 12000 } : o)),
    narrative: AUTHORED_NARRATIVE,
    accessCode: '482915',
    upside: schoolUpside({ roll: 200, feePerStudent: 12000, sharePercent: 30 }),
    ...over,
  });

/** Things we once promised and could not keep. */
const BROKEN = [
  /bring the devices/i,
  /kits in,/i,
  /our kits/i,
  /devices and hardware kits/i,
  /every child on a machine/i,
  /arrive with (the|our)/i,
  /nothing is (payable|held)/i,
  /accredited/i,
];

describe('what we promise a school', () => {
  it('never claims kits we have not bought, on any surface', () => {
    const messages = OUTREACH_ANGLES.map((a) =>
      outreachPlainText(a.id, { schoolName: 'Grange School', reference: 'R', shareUrl: 'https://x' }).body,
    );
    // Comments in the template explain old wording; a school never sees them.
    const printed = proposal().replace(/<!--[\s\S]*?-->/g, '');
    for (const text of [printed, ...messages]) {
      for (const claim of BROKEN) expect(text).not.toMatch(claim);
    }
  });

  it('asks a school being quoted for part of the first bill, and an agreed school only for what it agreed', () => {
    expect(startingMoney(null, money).label).toBe(`${FIRST_TERM_DEPOSIT_PERCENT}% before the first class`);
    expect(startingMoney({ deposit_amount: 500_000 }, money).label).toBe('Deposit of ₦500,000');
    expect(startingMoney({ deposit_amount: null }, money).label).toBe('No deposit');
  });

  it('does not print the face, fingerprint or tag builds, and leaves the edition alone', async () => {
    const rows = [{ year_number: 4, grade: 'Basic 4', theme: 'T', terms: [], capstone: 'Classroom Facial Recognition Security System.', portfolio: '3 Projects + 1 AI Security App.' }];
    const db = {
      from: (t: string) => {
        const chain: any = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({ data: { id: 'p', slug: 's', title: 'T', edition: 1, status: 'published' } }),
          order: async () => ({ data: t.endsWith('levels') ? rows : [] }),
        };
        return chain;
      },
    };
    const level = (await getPublishedProgression(db))!.levels[0];
    expect(level.capstone).toBe('Picture Sorter using a model they trained');
    expect(rows[0].capstone).toContain('Facial');
  });
});

describe('the one-page summary', () => {
  const page = (html: string) => html.slice(html.indexOf('<div class="page page-one">'), html.indexOf('<!-- Cover -->'));

  it('comes first and states the same fee and share as the pages behind it', () => {
    const p = page(proposal());
    expect(p).toContain('Grange School, Benin City');
    expect(p).toContain('₦12,000 per learner per term');
    // 200 learners at ₦12,000, of which the school keeps 30%.
    expect(p).toContain('₦720,000');
    expect(p).toContain('482915');
  });

  it('says when the sizes are only examples', () => {
    const p = page(proposal({ upside: schoolUpside({ roll: 0, feePerStudent: 12000, sharePercent: 30 }) }));
    expect(p).toContain('common school sizes');
  });

  it('still makes sense with no earnings to show', () => {
    const p = page(proposal({ upside: null, scopeToOffer: null }));
    expect(p).toContain('The fee');
    expect(p.replace(/onerror="[^"]*"/g, '')).not.toMatch(/undefined|NaN|null/);
  });
});
