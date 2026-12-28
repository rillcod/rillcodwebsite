import { brandContact, brandContactLine } from '@/config/brand';
import { FIT_ONE_PAGE_SCRIPT, onePage } from '@/lib/print/fit-one-page';

/**
 * The one paper every invoice is printed on. It is made to fit one A4 page: each figure is written once, long
 * lists use closer rows, and printing draws it slightly smaller if it only just runs over. A list that is really
 * long goes on to more pages with its headings repeated, and the total, the account and the signatures stay together.
 */

export type InvoiceSheetRow = { name: string; note?: string; /** One for each column after the first. */ cells: string[] };
export type InvoiceSheetSum = { label: string; value: string };
export type InvoiceSheet = {
  title: string;
  number: string;
  status: string;
  statusTone: 'good' | 'late' | 'waiting';
  billTo: { name: string; lines: Array<string | null | undefined> };
  facts: InvoiceSheetSum[];
  columns: string[];
  rows: InvoiceSheetRow[];
  sums: InvoiceSheetSum[];
  total: InvoiceSheetSum;
  credit?: string;
  shares?: InvoiceSheetSum[];
  account?: { bank_name: string; account_number: string; account_name: string; payment_note?: string | null } | null;
  message?: string;
  notes?: string | null;
  signatures?: string[];
  /** Adds Print and Close buttons, for an invoice opened at its own address. */
  buttons?: boolean;
};

const MARGIN = { topBottom: 11, sides: 13 };
/** From here on the rows are drawn closer together. */
const MANY_ROWS = 9;

export function invoiceMoney(currency?: string | null): (amount: number) => string {
  const code = (currency || 'NGN').toUpperCase();
  if (code === 'USD') return (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const sign = code === 'NGN' ? '\u20a6' : `${code} `;
  return (n) => `${sign}${n.toLocaleString('en-NG')}`;
}

const safe = (value: unknown) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');

const pairs = (items: InvoiceSheetSum[]) => items.map((i) => `<div><span class="label">${safe(i.label)}</span><b>${safe(i.value)}</b></div>`).join('');

export function invoiceSheetHtml(p: InvoiceSheet): string {
  const tone = { good: '#047857', late: '#b91c1c', waiting: '#b45309' }[p.statusTone];
  const billLines = p.billTo.lines.filter((line): line is string => !!line?.trim());

  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${safe(p.title)} ${safe(p.number)}</title>
<style>
@page{size:A4 portrait;margin:${MARGIN.topBottom}mm ${MARGIN.sides}mm}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Segoe UI',system-ui,Arial,sans-serif;background:#fff;color:#111827;font-size:13px;line-height:1.4;padding:20px 24px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet{max-width:780px;margin:0 auto}
.label{display:block;font-size:11px;color:#4b5563}
.top{display:flex;justify-content:space-between;gap:20px;border-bottom:3px solid #4c1d95;padding-bottom:12px;margin-bottom:14px}
.brand{display:flex;gap:12px;align-items:center}
.brand img{width:52px;height:52px;object-fit:contain}
.brand h1{font-size:19px;line-height:1.2;color:#4c1d95}
.brand p{font-size:11px;color:#4b5563}
.doc{text-align:right;flex-shrink:0;max-width:45%}
.doc h2{font-size:19px;line-height:1.2}
.doc .number{font-size:13px;font-weight:600;overflow-wrap:anywhere}
.status{display:inline-block;margin-top:4px;border:1px solid ${tone};color:${tone};border-radius:20px;padding:1px 10px;font-size:12px;font-weight:700}
.who{display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px 28px;margin-bottom:14px}
.who .to{flex:1 1 240px}
.who .to b{display:block;font-size:16px;line-height:1.3}
.who .facts{display:flex;flex-wrap:wrap;gap:10px 28px}
.who .facts b{font-size:14px}
table{width:100%;border-collapse:collapse}
thead{display:table-header-group}
th{background:#4c1d95;color:#fff;font-size:12px;font-weight:600;padding:7px 10px;text-align:right}
td{padding:7px 10px;text-align:right;border-bottom:1px solid #e5e7eb;vertical-align:top;font-variant-numeric:tabular-nums;white-space:nowrap}
th:first-child,td:first-child{text-align:left;white-space:normal;overflow-wrap:anywhere}
td .label{white-space:normal}
.many th,.many td{padding-top:3px;padding-bottom:3px}
tr{break-inside:avoid;page-break-inside:avoid}
.end{break-inside:avoid;page-break-inside:avoid}
.sums{margin:10px 0 12px auto;width:min(100%,360px)}
.sums div{display:flex;justify-content:space-between;gap:16px;padding:2px 10px}
.sums span{color:#374151}
.sums .total{margin-top:6px;background:#f3f0ff;border-radius:8px;padding:8px 10px;align-items:baseline;color:#4c1d95;font-weight:700}
.sums .total b{font-size:20px}
.box{border:1px solid #d1d5db;border-radius:8px;padding:8px 12px;margin-bottom:10px}
.box h3{font-size:12px;margin-bottom:4px}
.pairs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px 16px}
.pairs.two{grid-template-columns:repeat(2,minmax(0,1fr))}
.pairs b{font-size:14px;overflow-wrap:anywhere}
.good{border-color:#047857;color:#065f46}
.text{white-space:pre-line;overflow-wrap:anywhere}
.signs{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-top:34px;text-align:center}
.signs div{border-top:1px solid #374151;padding-top:4px;font-size:11px;color:#4b5563}
.foot{margin-top:12px;font-size:11px;color:#4b5563;text-align:center}
.no-print{display:flex;gap:10px;justify-content:flex-end;margin-bottom:16px}
.no-print button{min-height:44px;padding:0 20px;border-radius:10px;border:1px solid #d1d5db;background:#fff;font:600 14px inherit;cursor:pointer}
.no-print button:first-child{background:#4c1d95;border-color:#4c1d95;color:#fff}
@media print{body{padding:0}.sheet{max-width:none}.no-print{display:none!important}}
</style></head><body ${onePage(MARGIN.topBottom, MARGIN.sides)}>
<div class="sheet">
${p.buttons ? '<div class="no-print"><button type="button" onclick="window.print()">Print or save as PDF</button><button type="button" onclick="window.close()">Close</button></div>' : ''}
<div class="top">
  <div class="brand"><img src="/logo.png" alt=""/><div><h1>${safe(brandContact.legalName)}</h1><p>${safe(brandContactLine(' \u00b7 '))}</p><p>${safe(brandContact.address)}</p></div></div>
  <div class="doc"><h2>${safe(p.title)}</h2><div class="number">${safe(p.number)}</div><span class="status">${safe(p.status)}</span></div>
</div>
<div class="who">
  <div class="to"><span class="label">Bill to</span><b>${safe(p.billTo.name)}</b>${billLines.map((line) => `<span class="label">${safe(line)}</span>`).join('')}</div>
  <div class="facts">${pairs(p.facts)}</div>
</div>
<table${p.rows.length >= MANY_ROWS ? ' class="many"' : ''}>
<thead><tr>${p.columns.map((c) => `<th>${safe(c)}</th>`).join('')}</tr></thead>
<tbody>${p.rows.map((r) => `<tr><td><b>${safe(r.name)}</b>${r.note ? `<span class="label">${safe(r.note)}</span>` : ''}</td>${r.cells.map((c) => `<td>${safe(c)}</td>`).join('')}</tr>`).join('')
  || `<tr><td colspan="${p.columns.length}">Service fee</td></tr>`}</tbody>
</table>
<div class="end">
  <div class="sums">${p.sums.map((s) => `<div><span>${safe(s.label)}</span><b>${safe(s.value)}</b></div>`).join('')}<div class="total">${safe(p.total.label)}<b>${safe(p.total.value)}</b></div></div>
  ${p.credit ? `<div class="box good">${safe(p.credit)}</div>` : ''}
  ${p.shares?.length ? `<div class="box"><h3>How the fee is shared</h3><div class="pairs two">${pairs(p.shares)}</div></div>` : ''}
  ${p.account ? `<div class="box"><h3>Pay to</h3><div class="pairs">${pairs([{ label: 'Bank', value: p.account.bank_name }, { label: 'Account number', value: p.account.account_number }, { label: 'Account name', value: p.account.account_name }])}</div>${p.account.payment_note ? `<p class="label">${safe(p.account.payment_note)}</p>` : ''}</div>` : ''}
  ${p.message ? `<div class="box">${safe(p.message)}</div>` : ''}
  ${p.notes?.trim() ? `<div class="box text"><b>Notes:</b> ${safe(p.notes.trim())}</div>` : ''}
  ${p.signatures?.length ? `<div class="signs">${p.signatures.map((s) => `<div>${safe(s)}</div>`).join('')}</div>` : ''}
  <p class="foot">Made by computer \u00b7 ${safe(p.number)}</p>
</div>
</div>
${FIT_ONE_PAGE_SCRIPT}</body></html>`;
}
