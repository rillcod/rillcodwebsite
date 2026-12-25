import { describe, expect, it } from 'vitest';
import { buildPartnershipProposalHTML } from './proposal-html';
import { PARTNERSHIP_OFFERS } from '../offers';
import type { CurriculumProgression } from '../curriculum';
import type { PartnershipTerms } from '../terms';
import { defaultStudioConfig } from '../studio-config';
import { REASON_TO_PAY_PHOTO } from '../proposal-sections';
import { PARTNERSHIP_PHOTOS } from '../proposal-sections';
import { AUTHORED_NARRATIVE } from '../proposal-narrative';

const curriculum: CurriculumProgression = {
  id: 'prog-1',
  slug: 'k12-ai-coding',
  title: 'AI-Integrated Coding & Robotics Progression',
  subtitle: 'Basic 1 to SS 3',
  summary: null,
  edition: 1,
  status: 'published',
  levels: [
    {
      year_number: 1,
      grade: 'Basic 1',
      theme: 'Digital Discovery + AI Awareness',
      terms: [
        { term: 1, focus: 'Computer hardware basics, Scratch 3.0 UI & smart concepts.' },
        { term: 2, focus: 'Animations, sprite interaction, AI voice & toy control.' },
        { term: 3, focus: 'Storytelling games, intelligent responses & pattern games.' },
      ],
      capstone: 'Voice-Controlled Storytelling Robot.',
      portfolio: '3 Scratch Games + 1 AI Story.',
    },
    {
      year_number: 12,
      grade: 'SS 3',
      theme: 'Mobile AI + Tech Entrepreneurship',
      terms: [
        { term: 1, focus: 'Mobile app foundations.' },
        { term: 2, focus: 'On-device AI features.' },
        { term: 3, focus: 'Launch, pitch and portfolio.' },
      ],
      capstone: 'Shipped mobile AI product.',
      portfolio: '1 published app.',
    },
  ],
};

const school = { name: 'Bay-Flowers International School', city: 'Benin City', state: 'Edo' };
const base = { school, curriculum, reference: 'RC-PROP-0007', dateLabel: '14 August 2026' };


/** The money-page photograph as it appears in a src attribute. */
const REASON_PHOTO_SRC = REASON_TO_PAY_PHOTO.split('/').filter(Boolean).map(encodeURIComponent).join('/');

describe('the partnership proposal', () => {
  it('names the school it was prepared for', () => {
    const html = buildPartnershipProposalHTML(base);
    expect(html).toContain('Bay-Flowers International School');
    expect(html).toContain('Benin City, Edo');
    expect(html).toContain('RC-PROP-0007');
  });

  it('prints the curriculum from stored data, not a literal', () => {
    const html = buildPartnershipProposalHTML(base);

    expect(html).toContain('Digital Discovery + AI Awareness');
    expect(html).toContain('Computer hardware basics, Scratch 3.0 UI &amp; smart concepts.');
    expect(html).toContain('Voice-Controlled Storytelling Robot.');
    expect(html).toContain('Mobile AI + Tech Entrepreneurship');
  });

  it('splits primary and secondary onto their own pages', () => {
    const html = buildPartnershipProposalHTML(base);
    expect(html).toContain('Primary Pathway');
    expect(html).toContain('Secondary Pathway');
  });

  it('puts primary on one sheet and secondary on one sheet', () => {
    // Compact two-column cards fit six years on A4. Splitting at three
    // made a head teacher hunt across four sheets for one ladder.
    const grades = [
      'Basic 1', 'Basic 2', 'Basic 3', 'Basic 4', 'Basic 5', 'Basic 6',
      'JSS 1', 'JSS 2', 'JSS 3', 'SS 1', 'SS 2', 'SS 3',
    ];
    const full: CurriculumProgression = {
      ...curriculum,
      levels: grades.map((grade, i) => ({
        year_number: i + 1,
        grade,
        theme: `Theme ${i + 1}`,
        terms: [
          { term: 1, focus: 'a' },
          { term: 2, focus: 'b' },
          { term: 3, focus: 'c' },
        ],
        capstone: 'Capstone.',
        portfolio: 'Portfolio.',
      })),
    };
    const html = buildPartnershipProposalHTML({ ...base, curriculum: full });
    const primarySheets = html.split(/<div class="page[ "][^>]*>/).slice(1).filter((p) => p.includes('Primary Pathway'));
    expect(primarySheets).toHaveLength(1);
    expect(primarySheets[0]).toContain('Basic 1');
    expect(primarySheets[0]).toContain('Basic 6');
    expect(primarySheets[0]).toContain('From Basic 1 to Basic 6');

    const secondarySheets = html.split(/<div class="page[ "][^>]*>/).slice(1).filter((p) => p.includes('Secondary Pathway'));
    expect(secondarySheets).toHaveLength(1);
    expect(secondarySheets[0]).toContain('JSS 1');
    expect(secondarySheets[0]).toContain('SS 3');
  });

  it('prints only the pathway the desk picked, and Option A cannot grow SS 3', () => {
    const grades = [
      'Basic 1', 'Basic 2', 'Basic 3', 'Basic 4', 'Basic 5', 'Basic 6',
      'JSS 1', 'JSS 2', 'JSS 3', 'SS 1', 'SS 2', 'SS 3',
    ];
    const full: CurriculumProgression = {
      ...curriculum,
      levels: grades.map((grade, i) => ({
        year_number: i + 1,
        grade,
        theme: `Theme ${i + 1}`,
        terms: [
          { term: 1, focus: 'a' },
          { term: 2, focus: 'b' },
          { term: 3, focus: 'c' },
        ],
        capstone: 'Capstone.',
        portfolio: 'Portfolio.',
      })),
    };

    const primaryOnly = buildPartnershipProposalHTML({
      ...base,
      curriculum: full,
      stage: 'primary',
      scopeToOffer: 'B1',
    });
    expect(primaryOnly).toContain('Primary Pathway');
    expect(primaryOnly).not.toContain('Secondary Pathway');
    expect(primaryOnly).toContain('>Basic 6<');
    expect(primaryOnly).not.toContain('>JSS 1<');
    expect(primaryOnly).not.toContain('>SS 3<');

    const secondaryOnly = buildPartnershipProposalHTML({
      ...base,
      curriculum: full,
      stage: 'secondary',
      scopeToOffer: 'B2',
    });
    expect(secondaryOnly).toContain('Secondary Pathway');
    expect(secondaryOnly).not.toContain('Primary Pathway');
    expect(secondaryOnly).toContain('>JSS 1<');
    expect(secondaryOnly).toContain('>SS 3<');
    expect(secondaryOnly).not.toContain('>Basic 1<');

    // Option A's years are fixed on the offer. The pathway pages read that
    // line, so SS 3 cannot reappear because a template heading still names it.
    const optionA = buildPartnershipProposalHTML({
      ...base,
      curriculum: full,
      stage: 'both',
      scopeToOffer: 'A',
    });
    expect(optionA).toContain('Primary Pathway');
    expect(optionA).toContain('Secondary Pathway');
    expect(optionA).toContain('>SS 2<');
    expect(optionA).not.toContain('>SS 3<');
    expect(optionA).toContain('Basic 1 to SS 2');
    expect(optionA).not.toContain('By SS 3 a student has shipped');
  });

  it('offers all three standard options with their fees', () => {
    const html = buildPartnershipProposalHTML(base);

    for (const offer of PARTNERSHIP_OFFERS) {
      expect(html).toContain(`Option ${offer.code}`);
    }
    expect(html).toContain('₦25,000–₦30,000 per student per term');
    expect(html).toContain('₦10,000 per student per term');
    expect(html).toContain('₦15,000 per student per term');
  });

  it('states agreed terms once a rate exists, from the same record the MoU uses', () => {
    const agreedTerms: PartnershipTerms = {
      id: 't1',
      school_id: 's1',
      billing_model: 'per_student',
      currency: 'NGN',
      billing_cycle: 'term',
      amount_per_student: 30000,
      fixed_package_price: null,
      tiers: null,
      deposit_amount: null,
      rillcod_share_percent: 70,
      school_share_percent: 30,
      settlement_days: null,
      settlement_trigger: null,
      withdrawal_policy: null,
      minimum_students: null,
      status: 'agreed',
    };

    const html = buildPartnershipProposalHTML({ ...base, agreedTerms });

    expect(html).toContain('Agreed terms');
    expect(html).toContain('₦30,000 per student per term, shared Rillcod 70% / school 30%');
    // The menu stays, demoted — a school can still see what it did not take.
    expect(html).toContain('Standard options for reference');
  });

  it('shows the menu as a choice when nothing is agreed yet', () => {
    const html = buildPartnershipProposalHTML(base);
    expect(html).toContain('Three proposed shapes for the programme');
    expect(html).not.toContain('Agreed terms');
  });

  it('still renders without a curriculum rather than failing a quote', () => {
    const html = buildPartnershipProposalHTML({ ...base, curriculum: null });

    expect(html).toContain('Bay-Flowers International School');
    expect(html).toContain('Option A');
    expect(html).not.toContain('Primary Pathway');
  });

  it('always gives both sides somewhere to sign', () => {
    // The close and the signature block used to live inside the secondary-years
    // page, so a proposal whose curriculum did not load printed no closing and
    // nowhere to sign — on the document whose entire purpose is being agreed to.
    for (const input of [base, { ...base, curriculum: null }]) {
      const html = buildPartnershipProposalHTML(input);
      expect(html).toContain('Next step');
      expect(html).toContain('For RILLCOD LTD (trading as Rillcod Technologies)');
      expect(html).toContain('For Bay-Flowers International School');
    }
  });

  describe('when one option has been picked for this school', () => {
    /*
      A proposal that prints three options at the same size has made no
      recommendation — the head teacher is left to choose unaided, and some of
      them will take the cheapest rather than the right one. Once a shape has
      been chosen for a particular roll, one option leads and the rest become
      evidence that the price came off a standard menu.
    */
    it('leads with the quoted option and demotes the rest to one line', () => {
      const html = buildPartnershipProposalHTML({ ...base, scopeToOffer: 'B1' });

      expect(html).toContain('What we recommend for Bay-Flowers International School');
      expect(html).toContain('Recommended for your school');
      // Exactly one recommendation, and exactly one full card with it.
      expect(html.match(/Recommended for your school/g)).toHaveLength(1);
      expect(html.match(/class="offer offer-picked"/g)).toHaveLength(1);
      expect(html.match(/<article class="offer/g)).toHaveLength(1);

      // The other two are still there, small.
      expect(html).toContain('Also available on the standard menu');
      expect(html.match(/class="offer-alt"/g)).toHaveLength(2);
      expect(html).toContain('₦25,000–₦30,000 per student per term');
      expect(html).toContain('₦15,000 per student per term');
    });

    it('emphasises one option when two of them share a scope line', () => {
      // B1 and B2 are both "All classes, primary to secondary". Matching on the
      // scope lit up both of them, which is no emphasis at all.
      const html = buildPartnershipProposalHTML({
        ...base,
        scopeToOffer: 'All classes, primary to secondary',
      });

      expect(html.match(/class="offer offer-picked"/g)).toHaveLength(1);
    });

    it('prints the picked option on the cover, and not a hardcoded SS 3 heading', () => {
      const html = buildPartnershipProposalHTML({ ...base, scopeToOffer: 'A' });
      expect(html).toContain('Option A');
      expect(html).toContain('Extracurricular Club');
      expect(html).toContain('Recommended for your school');
      expect(html).not.toContain('JSS 1 to SS 3');
      expect(html).not.toContain('By SS 3 a student has shipped');
    });

    it('shows the whole menu as equals when nothing has been picked', () => {
      const html = buildPartnershipProposalHTML(base);

      expect(html).toContain('Three proposed shapes for the programme');
      expect(html).not.toContain('Recommended for your school');
      expect(html).not.toContain('Also available on the standard menu');
      expect(html.match(/<article class="offer/g)).toHaveLength(PARTNERSHIP_OFFERS.length);
    });
  });

  it('states the year range it is actually selling', () => {
    const full = buildPartnershipProposalHTML(base);
    expect(full).toContain('Basic 1 to SS 3');

    // Option A stops at SS 2, so the cover must not still claim SS 3.
    const scoped = buildPartnershipProposalHTML({ ...base, scopeToOffer: 'Basic 1 through SS 2' });
    expect(scoped).toContain('1 school year<');
    expect(scoped).not.toContain('Basic 1 to SS 3');
  });

  it('quotes one stage when that is all the school runs', () => {
    // A primary school reading about SS 3 learns we did not look at them.
    const primaryOnly = buildPartnershipProposalHTML({ ...base, stage: 'primary' });
    expect(primaryOnly).toContain('Primary Pathway');
    expect(primaryOnly).not.toContain('Secondary Pathway');
    expect(primaryOnly).toContain('>Basic 1<');
    expect(primaryOnly).not.toContain('Basic 1 to Basic 6');
    expect(primaryOnly).not.toContain('JSS 1 to SS 3');

    const secondaryOnly = buildPartnershipProposalHTML({ ...base, stage: 'secondary' });
    expect(secondaryOnly).toContain('Secondary Pathway');
    expect(secondaryOnly).not.toContain('Primary Pathway');

    // Either way there is still a place to sign.
    expect(primaryOnly).toContain('For RILLCOD LTD');
    expect(secondaryOnly).toContain('For RILLCOD LTD');
  });

  it('quotes all twelve years by default', () => {
    const both = buildPartnershipProposalHTML({ ...base, stage: 'both' });
    expect(both).toContain('Primary Pathway');
    expect(both).toContain('Secondary Pathway');
  });

  it('dates how long the quoted fees stand', () => {
    const html = buildPartnershipProposalHTML({ ...base, validUntilLabel: '12 November 2026' });

    expect(html).toContain('Fees valid until');
    expect(html).toContain('These fees stand until 12 November 2026');
  });

  it('says nothing about validity when none was set', () => {
    const html = buildPartnershipProposalHTML(base);
    expect(html).not.toContain('Fees valid until');
    expect(html).not.toContain('These fees stand until');
  });

  it('escapes a school name that contains markup', () => {
    const html = buildPartnershipProposalHTML({
      ...base,
      school: { name: '<script>alert(1)</script> Academy' },
    });

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('is a complete printable document', () => {
    const html = buildPartnershipProposalHTML(base);
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('@page { size: A4');
    expect(html.trimEnd().endsWith('</html>')).toBe(true);
  });
});

/**
 * The photographs are the only evidence in the document. They went missing for
 * a reason nothing else could catch: the desk builds its studio config from
 * `defaultStudioConfig()`, that defaulted to no photographs, and
 * `normaliseStudioConfig` honours an explicit empty array — so every proposal
 * issued from the desk quietly printed none, while a direct call to the
 * template (every test, and every render I measured) printed all six.
 */
describe('the photographs a proposal actually prints', () => {
  it('prints the house selection under the desk default', () => {
    const html = buildPartnershipProposalHTML({ ...base, studio: defaultStudioConfig() });

    for (const src of PARTNERSHIP_PHOTOS) {
      const encoded = src.replace(/^\//, '').split('/').map(encodeURIComponent).join('/');
      expect(html).toContain(encoded);
    }
  });

  it('prints all six across the two strips, none twice', () => {
    const html = buildPartnershipProposalHTML({ ...base, studio: defaultStudioConfig() });
    const srcs = [...html.matchAll(/<img src="([^"]*EVENTS[^"]*)"/g)].map((m) => m[1]);
    const gallery = srcs.filter((src) => !src.includes(REASON_PHOTO_SRC));

    expect(gallery).toHaveLength(6);
    expect(new Set(gallery).size).toBe(6);
    expect(srcs.some((src) => src.includes(REASON_PHOTO_SRC))).toBe(true);
  });

  it('still lets the studio clear them deliberately', () => {
    const studio = { ...defaultStudioConfig(), photos: [] };
    const html = buildPartnershipProposalHTML({ ...base, studio });

    expect(html).not.toContain('The programme running');
    // The money-page photograph is not the gallery. Clearing the strip
    // must not take the reason-to-pay frame with it.
    expect(html).toContain('What a parent would be paying for');
    expect(html).toContain(REASON_PHOTO_SRC);
  });
});

/**
 * The cover headline is the one narrative field a person types and a model
 * writes. It was interpolated raw while `opening` and `closing` beside it were
 * escaped — so an ampersand in a school's chosen headline printed as markup, and
 * anything sharper printed as markup too.
 *
 * Studio copy used to overlay this. That overlay is gone: leftover copilot
 * text in localStorage must not replace the narrative the composer approved.
 */
describe('the cover headline', () => {
  it('escapes an ampersand rather than printing entity soup', () => {
    const html = buildPartnershipProposalHTML({
      ...base,
      narrative: { ...AUTHORED_NARRATIVE, headline: 'Coding & Robotics' },
    });

    expect(html).toContain('Coding &amp; Robotics');
    expect(html).not.toContain('Coding &amp;amp; Robotics');
  });

  it('escapes markup in the narrative headline', () => {
    const html = buildPartnershipProposalHTML({
      ...base,
      narrative: { ...AUTHORED_NARRATIVE, headline: '<img src=x onerror=alert(1)>' },
    });

    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });

  it('prints the composer narrative, not leftover studio copy', () => {
    const html = buildPartnershipProposalHTML({
      ...base,
      narrative: { ...AUTHORED_NARRATIVE, headline: 'The school we actually wrote for' },
      studio: {
        ...defaultStudioConfig(),
        copy: { headline: 'A second editor was here', opening: 'Not this opening.' },
      },
    });

    expect(html).toContain('The school we actually wrote for');
    expect(html).not.toContain('A second editor was here');
    expect(html).not.toContain('Not this opening.');
  });
});

describe('the money page', () => {
  it('does not highlight the last option as if it were the quote', () => {
    const html = buildPartnershipProposalHTML({
      ...base,
      upside: {
        mode: 'menu',
        total: null,
        feePerStudent: 0,
        sharePercent: 30,
        cycle: 'term',
        rows: [
          { label: 'Option A', students: 150, rate: 25000, gross: 3_750_000, schoolShare: 1_125_000 },
          { label: 'Option B1', students: 150, rate: 10000, gross: 1_500_000, schoolShare: 450_000 },
          { label: 'Option B2', students: 150, rate: 15000, gross: 2_250_000, schoolShare: 675_000 },
        ],
      },
    });
    const returnPage = html.split(/<div class="page[ "][^>]*>/).slice(1).find((p) => p.includes("The school's share")) ?? '';
    expect(returnPage).toContain('Illustrated for');
    expect(returnPage).toContain('>Students<');
    expect(returnPage).toContain('150');
    expect(returnPage).toContain('@ ₦25,000 each');
    // Four columns beside the chart — quantity in the second, naira in the last two.
    expect(returnPage.match(/<th>/g)).toHaveLength(4);
    expect(returnPage).not.toContain('class="picked"');
    expect(returnPage).toContain('under each standard option');
  });

  it('names the quoted option when one has been picked', () => {
    const html = buildPartnershipProposalHTML({
      ...base,
      scopeToOffer: 'B1',
      upside: {
        mode: 'uptake',
        total: null,
        feePerStudent: 10000,
        sharePercent: 30,
        cycle: 'term',
        rows: [
          { label: 'Cautious start', students: 60, rate: 10000, gross: 600_000, schoolShare: 180_000 },
          { label: 'Typical uptake', students: 105, rate: 10000, gross: 1_050_000, schoolShare: 315_000 },
          { label: 'Whole school', students: 150, rate: 10000, gross: 1_500_000, schoolShare: 450_000 },
        ],
      },
    });
    const returnPage = html.split(/<div class="page[ "][^>]*>/).slice(1).find((p) => p.includes("The school's share")) ?? '';
    expect(returnPage).toContain('Option B1 at ₦10,000');
    expect(returnPage).toContain('class="picked"');
    expect(returnPage).toContain('What a parent would be paying for');
  });

  it('renders custom valueCopy text when provided and falls back to defaults when omitted', () => {
    const withCustom = buildPartnershipProposalHTML({
      ...base,
      scopeToOffer: 'B1',
      valueCopy: {
        title: 'Custom Parent Investment',
        kicker: 'Transparent Value',
        body: 'Every learner builds their own hardware project every term.',
        note: 'School payout is sent within 5 days of parent fee receipt.',
      },
    });
    expect(withCustom).toContain('Custom Parent Investment');
    expect(withCustom).toContain('Transparent Value');
    expect(withCustom).toContain('Every learner builds their own hardware project every term.');
    expect(withCustom).toContain('School payout is sent within 5 days of parent fee receipt.');
    expect(withCustom).toContain('</article>\n    <p class="value-note"><strong>School arrangement</strong>');
    expect(withCustom).not.toContain('max-height: 34mm');
    expect(withCustom).toContain('grid-template-columns: 48mm minmax(0, 1fr)');

    const withDefault = buildPartnershipProposalHTML({
      ...base,
      scopeToOffer: 'B1',
    });
    expect(withDefault).toContain('What a parent would be paying for');
    expect(withDefault).toContain('What the fee actually buys');
    expect(withDefault).toContain('A specialist in the room, every child building something');
    expect(withDefault).toContain('Your share follows who enrols.');
  });
});
