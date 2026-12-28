import type { River } from '@/lib/finance/school-river';
import { schoolWithSection } from './statement-html';

/** One section of one term, already shared out. */
export interface SplitLine {
  year: number;
  term: '1' | '2' | '3';
  section: string;
  count: number;
  amountPaid: number;
  facilities: number;
  balance: number;
  rillcod: number;
  offices: number;
  pct: number;
  keep: number;
  shares: ReadonlyArray<{ role: string; account: string; amount: number }>;
}
export interface OnePaymentBank { bank_name: string; account_name: string; account_number: string }

const TERMS = { '1': 'First', '2': 'Second', '3': 'Third' } as const;
const keyOf = (l: Pick<SplitLine, 'year' | 'term'>) => `${l.year}-${l.term}`;
const nameOf = (l: Pick<SplitLine, 'year' | 'term'>) => `${TERMS[l.term]} Term ${l.year}/${l.year + 1}`;
const sum = (lines: readonly SplitLine[], k: 'count' | 'amountPaid' | 'facilities' | 'balance' | 'rillcod' | 'offices') => lines.reduce((n, l) => n + l[k], 0);

/** Every term and section added up, and one total for each office of the school. */
export function addUpSplits(input: readonly SplitLine[]) {
  const lines = input.filter((l) => l.count > 0).sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
  const terms = [...new Map(lines.map((l) => [keyOf(l), nameOf(l)]))].map(([key, name]) => ({ key, name }));
  const offices = new Map<string, { role: string; account: string; byTerm: Record<string, number>; total: number }>();
  for (const l of lines) {
    const add = (role: string, account: string, amount: number) => {
      const id = role.trim().toUpperCase();
      const was = offices.get(id) ?? { role: role.trim(), account: '', byTerm: {}, total: 0 };
      offices.set(id, { ...was, account: account.trim() || was.account, byTerm: { ...was.byTerm, [keyOf(l)]: (was.byTerm[keyOf(l)] ?? 0) + amount }, total: was.total + amount });
    };
    for (const s of l.shares) add(s.role || 'Other', s.account, s.amount);
    // Shares that do not add up to the school's part are shown, never hidden.
    const rest = l.offices - l.shares.reduce((n, s) => n + s.amount, 0);
    if (Math.abs(rest) >= 1) add('Not given to an office yet', '', rest);
  }
  const total = { count: sum(lines, 'count'), amountPaid: sum(lines, 'amountPaid'), facilities: sum(lines, 'facilities'), balance: sum(lines, 'balance'), rillcod: sum(lines, 'rillcod'), offices: sum(lines, 'offices') };
  return { lines, terms, offices: [...offices.values()], total, school: total.facilities + total.offices };
}

/**
 * How much of Rillcod's part has reached us for exactly these terms. Null when the payment records
 * are not counting the same thing (an invoice for another amount, or only one section on the paper).
 */
export function receivedFor(river: River | null, input: readonly SplitLine[]): number | null {
  if (!river) return null;
  const { terms, total } = addUpSplits(input);
  const bends = river.bends.filter((b) => terms.some((t) => t.key === b.term));
  if (bends.length !== terms.length || Math.abs(bends.reduce((n, b) => n + b.due, 0) - total.rillcod) >= 1) return null;
  return bends.reduce((n, b) => n + b.due - b.left, 0);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The settlement of several terms as one payment: what to pay, how it was worked out, and every part of it. */
export function onePaymentHtml(input: {
  schoolName: string; sections: string; lines: readonly SplitLine[]; banks: readonly OnePaymentBank[];
  money: (n: number) => string; received?: number | null; offices: boolean; next?: string;
  signed: { prepared?: string; audited?: string; approved?: string };
}): string {
  const { money } = input;
  const { lines, terms, offices, total, school } = addUpSplits(input.lines);
  const received = Math.min(input.received ?? 0, total.rillcod), left = total.rillcod - received;
  const pcts = new Set(lines.map((l) => l.pct)), keeps = new Set(lines.map((l) => l.keep));
  const pct = pcts.size === 1 ? [...pcts][0] : null, keep = keeps.size === 1 ? [...keeps][0] : null;
  const cells = (...all: number[]) => all.map((n) => `<td class="r">${n ? money(n) : '-'}</td>`).join('');
  const facilities = total.facilities > 0;
  const figures = (g: typeof total) => `<td class="r">${g.count}</td>${facilities ? cells(g.amountPaid, g.facilities, g.balance) : cells(g.amountPaid)}${cells(g.rillcod, g.offices)}`;
  const top = (title: string) => `<div class="top"><div><b>RILLCOD TECHNOLOGIES</b><span class="muted">www.rillcod.com</span></div><div><b>${title}</b><span class="muted">${new Date().toLocaleDateString('en-GB')}</span></div></div>
<h1>${esc(schoolWithSection(input.schoolName, input.sections))}</h1><div class="muted">${esc(input.sections)}, ${terms.length} term${terms.length === 1 ? '' : 's'}: ${terms.map((t) => t.name).join(', ')}</div>`;
  const sign = `<div class="sign">${([['Prepared by', input.signed.prepared], ['Checked by', input.signed.audited], ['Approved by', input.signed.approved]] as const).map(([what, who]) => `<div><i></i><b>${esc(who || '')}&nbsp;</b><span class="muted">${what}, sign and date</span></div>`).join('')}</div>`;
  const addAll = (own: readonly SplitLine[]) => ({ count: sum(own, 'count'), amountPaid: sum(own, 'amountPaid'), facilities: sum(own, 'facilities'), balance: sum(own, 'balance'), rillcod: sum(own, 'rillcod'), offices: sum(own, 'offices') });
  // Primary and secondary are kept apart, so either can be paid on its own.
  const sections = [...new Set(lines.map((l) => l.section))];
  const wide = terms.length > 3;
  const officePage = !input.offices || !offices.length ? '' : `<div class="page">${top('SCHOOL’S PART')}
<div class="big">${money(school)}</div><div class="muted">The school’s part in all. One total for each office, so each can be paid once.</div>
<table class="${wide ? 'small' : ''}"><thead><tr><th>Office</th>${terms.map((t) => `<th class="r">${t.name.replace(' Term ', ' Term<br>')}</th>`).join('')}<th class="r">Pay once</th><th>Account number</th></tr></thead>
<tbody>${offices.map((o) => `<tr><td>${esc(o.role)}</td>${cells(...terms.map((t) => o.byTerm[t.key] ?? 0))}<td class="r"><b>${money(o.total)}</b></td><td>${esc(o.account)}</td></tr>`).join('')}
<tr class="sub"><td>Offices together</td>${cells(...terms.map((t) => sum(lines.filter((l) => keyOf(l) === t.key), 'offices')), total.offices)}<td></td></tr>
${facilities ? `<tr><td>School facilities</td>${cells(...terms.map((t) => sum(lines.filter((l) => keyOf(l) === t.key), 'facilities')), total.facilities)}<td></td></tr>` : ''}</tbody>
<tfoot><tr><td>School’s part in all</td>${cells(...terms.map((t) => { const own = lines.filter((l) => keyOf(l) === t.key); return sum(own, 'offices') + sum(own, 'facilities'); }), school)}<td></td></tr></tfoot></table>
<p>Check: Rillcod ${money(total.rillcod)} + school ${money(school)} = ${money(total.rillcod + school)}, the same as the total paid.</p>${sign}</div>`;

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Settlement, one payment</title><style>
@page{size:A4 portrait;margin:12mm}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;background:#fff;color:#0f172a;font:11pt/1.4 'Segoe UI',Arial,sans-serif}
.page+.page{break-before:page;padding-top:1px}
.top{display:flex;justify-content:space-between;gap:16px;border-top:4px solid #0f172a;border-bottom:1px solid #64748b;padding:8px 0;margin-bottom:14px}
.top b{display:block;font-size:14pt}.top div:last-child{text-align:right}.muted{color:#475569;font-size:10pt}
h1{font-size:17pt;margin:0 0 2px;line-height:1.2}h2{font-size:12pt;margin:16px 0 0}.big{font-size:25pt;font-weight:800;margin:10px 0 0;line-height:1.2}
.pay{display:flex;flex-wrap:wrap;gap:8px 28px;border:2px solid #0f172a;background:#f1f5f9;padding:10px 14px;margin-top:12px}.pay>div{flex:1 1 40%}.pay .big{margin:0}
table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #94a3b8;padding:5px 7px;text-align:left;font-size:10pt}th{background:#0f172a;color:#fff}.r{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.steps{max-width:130mm}.small th,.small td{padding:4px}.parts tr:first-child td{border-top:2px solid #0f172a}.sub td{font-weight:700;background:#f8fafc}tr{break-inside:avoid}
tfoot td{font-weight:800;background:#e2e8f0;border-top:2px solid #0f172a}tfoot{display:table-row-group}
.sign{display:flex;gap:18px;margin-top:34px;break-inside:avoid}.sign>div{flex:1}.sign i{display:block;border-top:1px solid #0f172a;margin-bottom:4px}.sign b{display:block;font-size:10pt}
</style></head><body><div class="page">${top(terms.length > 1 ? 'SETTLEMENT, ONE PAYMENT' : 'SETTLEMENT SUMMARY')}
<div class="pay"><div><span>${received > 0 && left <= 0 ? 'Rillcod’s part, fully paid' : terms.length > 1 ? 'Pay Rillcod once' : 'Pay Rillcod'}</span><div class="big">${money(left > 0 ? left : total.rillcod)}</div>${received > 0 && left > 0 ? `<span class="muted">${money(total.rillcod)} in all, less ${money(received)} already received</span>` : `<span class="muted">${terms.length > 1 ? `For all ${terms.length} terms together` : `For ${terms[0]?.name ?? 'this term'}`}</span>`}</div>
${left > 0 ? input.banks.slice(0, 2).map((b) => `<div><span class="muted">Pay into</span><br><b>${esc(b.account_number)}</b><br>${esc(b.bank_name)}<br>${esc(b.account_name)}</div>`).join('') : ''}</div>
<h2>How it was worked out</h2>
<table class="steps"><tbody><tr><td>Total paid, ${total.count} payments</td>${cells(total.amountPaid)}</tr>
${facilities ? `<tr><td>Less school facilities${keep != null ? `, ${money(keep)} for each` : ''}</td>${cells(total.facilities)}</tr><tr class="sub"><td>Left to share</td>${cells(total.balance)}</tr>` : ''}
<tr class="sub"><td>Rillcod’s part${pct != null ? `, ${pct}%` : ''}</td>${cells(total.rillcod)}</tr><tr><td>School offices${pct != null ? `, ${Math.round((100 - pct) * 100) / 100}%` : ''}</td>${cells(total.offices)}</tr></tbody></table>
<h2>Each term and section</h2>
<table><thead><tr><th>Term</th><th>Section</th><th class="r">Paid by</th><th class="r">Total paid</th>${facilities ? '<th class="r">Facilities</th><th class="r">To share</th>' : ''}<th class="r">Rillcod</th><th class="r">Offices</th></tr></thead>
<tbody>${terms.map((t) => {
    const own = lines.filter((l) => keyOf(l) === t.key);
    return own.map((l) => `<tr><td>${t.name}</td><td>${esc(l.section)}</td>${figures(l)}</tr>`).join('') + (own.length > 1 && terms.length > 1 ? `<tr class="sub"><td colspan="2">${t.name} together</td>${figures(addAll(own))}</tr>` : '');
  }).join('')}</tbody>
${sections.length > 1 && terms.length > 1 ? `<tbody class="parts">${sections.map((s) => `<tr class="sub"><td colspan="2">${esc(s)}, all ${terms.length} terms</td>${figures(addAll(lines.filter((l) => l.section === s)))}</tr>`).join('')}</tbody>` : ''}
<tfoot><tr><td colspan="2">All together</td>${figures(total)}</tr></tfoot></table>
${input.next ? `<p class="muted">${esc(input.next)}</p>` : ''}${officePage ? '' : sign}</div>${officePage}</body></html>`;
}

type Cell = string | number;
/** The same record as plain tables, for PDF, Word and Excel. */
export function onePaymentTables(input: { schoolName: string; sections: string; lines: readonly SplitLine[]; money: (n: number) => string; received?: number | null; offices: boolean }): Array<{ title: string; subtitle: string; summaryItems: Array<{ label: string; value: string }>; head: string[]; body: Cell[][] }> {
  const { money } = input;
  const { lines, terms, offices, total, school } = addUpSplits(input.lines);
  const facilities = total.facilities > 0, left = Math.max(0, total.rillcod - (input.received ?? 0));
  const figures = (own: readonly SplitLine[]): Cell[] => [sum(own, 'count'), sum(own, 'amountPaid'), ...(facilities ? [sum(own, 'facilities'), sum(own, 'balance')] : []), sum(own, 'rillcod'), sum(own, 'offices')];
  const ofTerm = (key: string) => lines.filter((l) => keyOf(l) === key);
  const sections = [...new Set(lines.map((l) => l.section))];
  const many = terms.length > 1;
  const subtitle = `${input.sections}, ${terms.map((t) => t.name).join(', ')}`;
  const first = {
    title: `${schoolWithSection(input.schoolName, input.sections)}: ${many ? 'settlement, one payment' : 'settlement summary'}`, subtitle,
    summaryItems: [
      { label: 'Payments', value: String(total.count) }, { label: 'Total paid', value: money(total.amountPaid) }, { label: 'School’s part', value: money(school) },
      { label: input.received ? 'Left to pay Rillcod' : many ? 'Pay Rillcod once' : 'Pay Rillcod', value: money(left) },
    ],
    head: ['Term', 'Section', 'Paid by', 'Total paid', ...(facilities ? ['Facilities', 'To share'] : []), 'Rillcod', 'Offices'],
    body: [
      ...terms.flatMap((t) => { const own = ofTerm(t.key); return [...own.map((l) => [t.name, l.section, ...figures([l])]), ...(own.length > 1 && many ? [[t.name, 'Together', ...figures(own)]] : [])]; }),
      ...(sections.length > 1 && many ? sections.map((s) => [`All ${terms.length} terms`, s, ...figures(lines.filter((l) => l.section === s))]) : []),
      ['All together', '', ...figures(lines)],
    ] as Cell[][],
  };
  if (!input.offices || !offices.length) return [first];
  const row = (name: string, of: (key: string) => number, all: number, account = ''): Cell[] => [name, ...terms.map((t) => of(t.key)), ...(many ? [all] : []), account];
  return [first, {
    title: `${schoolWithSection(input.schoolName, input.sections)}: school’s part`, subtitle,
    summaryItems: [{ label: 'Offices', value: money(total.offices) }, { label: 'Facilities', value: money(total.facilities) }, { label: 'School’s part in all', value: money(school) }],
    head: ['Office', ...terms.map((t) => t.name), ...(many ? ['Pay once'] : []), 'Account number'],
    body: [
      ...offices.map((o) => row(o.role, (k) => o.byTerm[k] ?? 0, o.total, o.account)),
      ...(facilities ? [row('School facilities', (k) => sum(ofTerm(k), 'facilities'), total.facilities)] : []),
      row('School’s part in all', (k) => sum(ofTerm(k), 'facilities') + sum(ofTerm(k), 'offices'), school),
    ],
  }];
}
