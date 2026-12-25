/**
 * The whole offer on one A4 sheet, in front of the full proposal.
 *
 * A school owner reads one page standing up and nine pages never. This sheet is
 * the one handed over at a visit: what the school gets, what it earns from its
 * own numbers, what starting costs, and one low-risk way to begin. The scan
 * card opens the full version behind it.
 *
 * It is a sheet of the same document rather than a second kind of document, so
 * it carries the same reference, the same fee and the same share. There is
 * nothing here to keep in step.
 */
import { brandAssets, brandContact } from '@/config/brand';
import { escapeHtml as esc } from '../signing';
import { EQUIPMENT, startingMoney } from '../promises';
import type { PartnershipOffer } from '../offers';
import type { SchoolUpside, UpsideRow } from '../proposal-sections';
import { describeTerms, type PartnershipTerms } from '../terms';
import { assetUrl } from './asset-url';

export type OnePageInput = {
  school: { name: string };
  location: string;
  /** "Basic 1 to SS 3", read off the years being quoted. */
  rangeLabel: string;
  /** Zero when every year has its own plan. */
  groupCount?: number;
  reference: string;
  dateLabel: string;
  validUntilLabel?: string | null;
  agreedTerms?: PartnershipTerms | null;
  offer: PartnershipOffer | null;
  upside?: SchoolUpside | null;
  accessCode?: string | null;
  accessQrDataUrl?: string | null;
  accessPending?: boolean;
};

const money = (n: number) => `₦${Math.round(n).toLocaleString('en-NG')}`;

function feeLine(input: OnePageInput): string {
  if (input.agreedTerms) return describeTerms(input.agreedTerms);
  const o = input.offer;
  if (!o) return 'Three options, priced on the fees page of the full proposal';
  const price = o.priceTo > o.priceFrom ? `${money(o.priceFrom)} to ${money(o.priceTo)}` : money(o.priceFrom);
  return `${price} per learner per term · ${o.cadence}`;
}

function earningsTable(u: SchoolUpside): string {
  const rows: UpsideRow[] = u.total ? [...u.rows, u.total] : u.rows;
  const row = (r: UpsideRow, last: boolean) => `
        <tr${last ? ' class="on"' : ''}>
          <td>${esc(r.label)}</td>
          <td>${r.students > 0 ? r.students : '—'}</td>
          <td>${esc(money(r.gross))}</td>
          <td><b>${esc(money(r.schoolShare))}</b></td>
        </tr>`;
  return `
    <table class="op-table">
      <thead><tr><th></th><th>Learners</th><th>Fees a ${esc(u.cycle)}</th><th>Your school keeps ${u.sharePercent}%</th></tr></thead>
      <tbody>${rows.map((r, i) => row(r, u.mode !== 'menu' && i === rows.length - 1)).join('')}</tbody>
    </table>`;
}

export function onePageSummary(input: OnePageInput): string {
  const u = input.upside;
  const start = startingMoney(input.agreedTerms, money);
  const scan = input.accessCode || input.accessPending;

  const gets: Array<[string, string]> = [
    ['Something parents can see', 'Every learner finishes a project each term, ready for your open day.'],
    ['No extra work for your teachers', 'Our facilitator teaches, marks and writes the report for every learner.'],
    ['Slower learners get help first', 'The basic task comes first, and you hear from us if a child falls behind.'],
    ['Results you can check', 'Each term you see attendance, scores and which learners need more help.'],
    ['Income without new spending', 'You keep a share of every fee. You hire nobody.'],
    [EQUIPMENT.label, EQUIPMENT.short],
  ];
  const steps: Array<[string, string]> = [
    ['We show your parents', 'A free session with one of your classes, with parents invited.'],
    ['You agree one term', `${start.label}${start.short ? `. ${start.short}` : ''}.`],
    ['We review it together', 'At the end of the term you see the work and the reports, then decide whether to continue.'],
  ];

  return `
<!-- The whole offer on one sheet. Printed alone from the preview for a visit. -->
<div class="page page-one">
  <div class="op-head">
    <img src="${esc(assetUrl(brandAssets.logo))}" alt="" onerror="this.onerror=null;this.src='${brandAssets.logoCloudinary}';" />
    <div>
      <div class="op-brand">${esc(brandContact.displayName)}</div>
      <div class="op-tag">${esc(brandContact.tagline)}</div>
    </div>
    <div class="op-ref">${esc(input.dateLabel)}<br>${esc(input.reference)}</div>
  </div>

  <section class="op-lead">
    <div class="op-for">For ${esc(input.school.name)}${input.location ? `, ${esc(input.location.split(',')[0])}` : ''}</div>
    <h1>Your learners in charge of AI, not copying from it</h1>
    <p>We run weekly coding and AI lessons on your timetable${input.rangeLabel ? `, for ${esc(input.rangeLabel)}` : ''}${(input.groupCount ?? 0) > 1 ? `, taught in ${input.groupCount} age groups` : ''}. Your school keeps a share of the fees, and parents see a child who can build, check and explain their own work.</p>
  </section>

  <section>
    <h2>What your school gets</h2>
    <div class="op-gets">${gets.map(([t, b]) => `<div><b>${esc(t)}</b>${esc(b)}</div>`).join('')}</div>
  </section>

  <section>
    <h2>${u ? 'What your school earns' : 'The fee'}</h2>
    <p class="op-fee">${esc(feeLine(input))}</p>
    ${u ? earningsTable(u) : ''}
    ${u?.mode === 'illustrative' ? '<p class="op-note">We do not have your enrolment yet, so these are common school sizes.</p>' : ''}
  </section>

  <section>
    <h2>Start with one term</h2>
    <div class="op-steps">${steps.map(([t, b], i) => `<div><span>${i + 1}</span><b>${esc(t)}</b>${esc(b)}</div>`).join('')}</div>
  </section>

  <section>
  <div class="op-foot">
    ${scan
      ? input.accessQrDataUrl
        ? `<img class="op-qr" src="${esc(input.accessQrDataUrl)}" alt="Scan to read the full proposal" />`
        : '<div class="op-qr op-qr-pending"></div>'
      : ''}
    <div>
      <b class="op-foot-t">${scan ? 'Scan to read the full proposal' : 'The full proposal follows this page'}</b>
      ${input.accessCode ? `<div>Or open ${esc(brandContact.web)}/p and type <b>${esc(input.accessCode)}</b></div>` : ''}
      <div>Call or WhatsApp <b>${esc(brandContact.phone)}</b> · ${esc(brandContact.email)}</div>
      ${input.validUntilLabel ? `<div>These fees stand until ${esc(input.validUntilLabel)}.</div>` : ''}
    </div>
  </div>
  </section>
</div>
`;
}

/** Nothing on this sheet is set below 10pt: it is read standing up. */
export const onePageStyles = `
  .op-head { display: flex; align-items: center; gap: 4mm; flex: none; background: #0f172a; color: #fff; margin: -14mm -13mm 0; padding: 5mm 13mm; border-bottom: 1.4mm solid #dc2626; }
  .op-head img { width: 15mm; height: 15mm; object-fit: contain; background: #fff; border-radius: 2mm; padding: 1.2mm; }
  .op-brand { font: 800 17pt/1.1 "Plus Jakarta Sans", "Inter", sans-serif; }
  .op-tag { font-size: 10pt; color: #cbd5e1; margin-top: .8mm; }
  .op-ref { margin-left: auto; text-align: right; font-size: 10pt; line-height: 1.5; color: #cbd5e1; }
  .page-one > section { margin-bottom: 0; }
  .page-one h1 { font-size: 23pt; line-height: 1.15; margin: 1.5mm 0 2mm; max-width: none; }
  .page-one h2 { font-size: 14pt; margin-bottom: 2.6mm; padding-bottom: 1.8mm; }
  .page-one p { margin: 0; }
  .op-for { font-size: 11.5pt; font-weight: 700; color: #2563eb; }
  .op-gets { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm 8mm; font-size: 10.4pt; line-height: 1.42; color: #475569; }
  .op-gets b, .op-steps b { display: block; font-size: 11.2pt; color: #0f172a; margin-bottom: .6mm; }
  .page-one .op-fee { font-size: 11.4pt; font-weight: 600; color: #0f172a; margin-bottom: 2.5mm; }
  .page-one .op-note { font-size: 10pt; color: #64748b; margin-top: 1.5mm; }
  .op-table { width: 100%; border-collapse: collapse; margin: 0; font-size: 10.6pt; }
  .op-table th { background: #f1f5f9; color: #334155; font-size: 10pt; font-weight: 700; text-align: right; padding: 1.7mm 3mm; text-transform: none; letter-spacing: 0; }
  .op-table td { text-align: right; padding: 1.7mm 3mm; border-bottom: 1px solid #e2e8f0; font-variant-numeric: tabular-nums; }
  .op-table th:first-child, .op-table td:first-child { text-align: left; }
  .op-table .on td { background: #eff6ff; color: #0f172a; font-weight: 700; }
  .op-steps { display: grid; grid-template-columns: 1fr 1.35fr 1.1fr; gap: 6mm; font-size: 10.2pt; line-height: 1.42; color: #475569; }
  .op-steps span { display: inline-flex; align-items: center; justify-content: center; width: 6.5mm; height: 6.5mm; border-radius: 50%; background: #2563eb; color: #fff; font-weight: 800; font-size: 10pt; margin-bottom: 1.2mm; }
  .op-foot { display: flex; align-items: center; gap: 5mm; background: #0f172a; color: #cbd5e1; border-radius: 2.5mm; padding: 4mm 5mm; font-size: 10.2pt; line-height: 1.55; }
  .op-foot b { color: #fff; }
  .op-foot-t { display: block; font-size: 12.5pt; }
  .op-qr { width: 30mm; height: 30mm; flex: none; background: #fff; padding: 1.8mm; border-radius: 2mm; display: block; }
  .op-qr-pending { background: rgba(255,255,255,.12); border: 2px dashed rgba(255,255,255,.45); }
  .robot-note { font-size: 10pt; margin: 2mm 0 0; flex: none; }
  /* "Print one page" marks the document; everything else stays out. */
  @media print {
    html.only-one-page .page:not(.page-one) { display: none !important; }
    html.only-one-page .page-one { page-break-after: auto !important; break-after: auto !important; }
  }`;
