import { brandContact } from '@/config/brand';
import { escapeHtml } from '@/lib/partnerships/signing';
import { shortClass } from '@/lib/timetable/class-times';
import { sayPhone, totals, type Payer, type WhoPaidData } from './who-paid';

const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-NG')}`;
const day = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export type PaperChoice = { who: 'all' | 'paid' | 'unpaid'; classes: string[] | null; amounts: boolean; /** Parents' phone numbers, for our own staff only. */ phones?: boolean; sharing: boolean; /** Places for the school and Rillcod to sign. */ sign: boolean; note: string };
export const WHO_WORDS = { all: 'Everyone', paid: 'Those who have paid', unpaid: 'Those with no payment yet' } as const;
export const wants = (who: PaperChoice['who'], p: Pick<Payer, 'state'>) => who === 'all' || (who === 'paid' ? p.state === 'paid' : p.state === 'none' || p.state === 'part');

/** The paper for the school: who has paid in each class, and how the money is shared. */
export function whoPaidHtml(data: WhoPaidData, choice: PaperChoice, options: { logo: string; date: string }): string {
  const classes = data.classes.filter((c) => !choice.classes || choice.classes.includes(c.id ?? c.name)).map((c) => ({ ...c, people: c.people.filter((p) => wants(choice.who, p)) })).filter((c) => c.people.length);
  const loose = choice.who === 'unpaid' || choice.classes ? [] : data.notInClass;
  const fees = data.terms.how === 'school';
  const t = totals(data), payers = t.learners - t.free;
  const phones = !!choice.phones && classes.some((c) => c.people.some((p) => p.reach)), columns = 4 + Number(choice.amounts) + Number(phones);
  const MARK = { paid: ['Paid', 'on'], part: ['Part', 'half'], none: ['Not yet', ''], free: ['Free', 'free'] } as const;
  const row = (name: string, n: number, paid: Payer['payments'], state: Payer['state'], label = '', reach?: Payer['reach']) => {
    const total = paid.reduce((a, p) => a + (p.amount ?? 0), 0);
    return `<tr class="${state}"><td class="n">${n}</td><td><b>${escapeHtml(name)}</b>${label ? `<small>${escapeHtml(label)}</small>` : ''}</td><td class="s"><i class="${MARK[state][1]}"></i>${MARK[state][0]}</td><td class="p">${state === 'free' ? '' : paid.map((p) => escapeHtml([p.receipt || (p.withFees ? 'With school fees' : ''), day(p.date)].filter(Boolean).join(', '))).join('<br>')}</td>${choice.amounts ? `<td class="r">${total ? naira(total) : ''}</td>` : ''}${phones ? `<td class="f">${reach?.tel ? `${sayPhone(reach.tel)}${reach.parent ? `<small>${escapeHtml(reach.parent)}</small>` : ''}` : ''}</td>` : ''}</tr>`;
  };
  const table = (title: string, body: string, count: string) => `<section class="class"><table><colgroup><col style="width:38px"><col><col style="width:86px"><col style="width:${phones ? 24 : 31}%">${choice.amounts ? '<col style="width:86px">' : ''}${phones ? '<col style="width:124px">' : ''}</colgroup><thead><tr class="t"><th colspan="${columns}"><div><span>${escapeHtml(title)}</span><span>${count}</span></div></th></tr><tr class="h"><th class="n">No.</th><th>Learner</th><th class="s">Status</th><th class="p">${fees ? 'How it was paid' : 'Receipt and date'}</th>${choice.amounts ? '<th class="r">Amount</th>' : ''}${phones ? '<th class="f">Parent</th>' : ''}</tr></thead><tbody>${body}</tbody></table></section>`;
  const money: Array<[string, string]> = [[`Received from ${t.payers} payment${t.payers === 1 ? '' : 's'}`, naira(t.received)], ...(t.facilities ? [[`School facilities, ${naira(data.terms.keep)} each`, naira(t.facilities)] as [string, string]] : []), [`School${t.facilities ? ', with facilities' : `, ${Math.round((100 - data.terms.pct) * 100) / 100}%`}`, naira(t.school)], [`Rillcod, ${data.terms.pct}%${t.facilities ? ' of the rest' : ''}`, naira(t.rillcod)], ...(t.online ? [['Paid online to Rillcod', naira(t.online)] as [string, string]] : []), ['Already sent to Rillcod', naira(t.sent - t.online)]];
  const share = (n: number) => (payers ? Math.round((n / payers) * 1000) / 10 : 0);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(data.schoolName)} payments ${escapeHtml(data.term.label)}</title><style>
@page{size:A4;margin:12mm 13mm 16mm;@bottom-left{content:"${brandContact.displayName}   ${brandContact.phoneShort}   ${brandContact.email}";font:9pt 'Segoe UI',Arial,sans-serif;color:#475569}@bottom-right{content:"Page " counter(page) " of " counter(pages);font:9pt 'Segoe UI',Arial,sans-serif;color:#475569}}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;font:10.5pt/1.4 'Segoe UI',Arial,sans-serif;color:#0f172a;background:#fff;font-variant-numeric:tabular-nums}
header{display:flex;align-items:center;gap:14px;padding-bottom:12px}header img{height:62px}.name{font-size:19pt;font-weight:800;letter-spacing:.2px;line-height:1.1;color:#0e1b3d}.name em{font-style:normal;color:#c81e1e}.reach{margin-left:auto;text-align:right;font-size:10pt;color:#334155}
.rule{height:5px;display:flex}.rule span:first-child{flex:3;background:#1d4ed8}.rule span:last-child{flex:1;background:#dc2626}
.title{display:flex;justify-content:space-between;align-items:flex-end;gap:20px;margin:18px 0 14px}h1{margin:0;font-size:22pt;font-weight:800;line-height:1.15;color:#0e1b3d}.title p{margin:4px 0 0;font-size:12pt}.when{text-align:right;white-space:nowrap}
.sum{display:grid;grid-template-columns:${choice.sharing ? '1fr 1fr' : '1fr'};border:1.5px solid #0e1b3d;border-radius:10px;overflow:hidden;margin-bottom:18px;break-inside:avoid}.sum>div{padding:16px 18px}.sum>div+div{border-left:1px solid #b6c2d9}
.big{font-size:27pt;font-weight:800;line-height:1.05}.big{color:#0e1b3d}.say{font-size:11pt;color:#334155}.bar{display:flex;gap:2px;height:10px;border-radius:5px;overflow:hidden;background:#e2e8f0;margin:10px 0}.bar span{display:block}.key{display:flex;gap:16px;font-size:10.5pt}
.class{margin-bottom:16px}table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}tr{break-inside:avoid}th,td{text-align:left;padding:5.5px 8px;vertical-align:top}
.t th{background:#eaf0fb;color:#0e1b3d;border-top:2.5px solid #0e1b3d;font-size:12pt;padding:7px 10px}.t div{display:flex;justify-content:space-between;gap:12px}.h th{font-size:9.5pt;color:#334155;border-bottom:1.5px solid #0e1b3d}tbody td{border-bottom:1px solid #dbe2ee}tbody b{font-weight:600}
.n{width:38px;text-align:right;color:#475569}.s{width:84px;white-space:nowrap}.p{width:32%}.r{width:86px;text-align:right;white-space:nowrap;font-weight:600}.f{white-space:nowrap}.f small{white-space:normal}small{display:block;font-size:9.5pt;color:#475569}
i{display:inline-block;width:11px;height:11px;border-radius:50%;border:1.6px solid #64748b;margin-right:7px;vertical-align:-1px}i.on{background:#1d4ed8;border-color:#1d4ed8}i.half{background:linear-gradient(90deg,#b45309 50%,#fff 50%);border-color:#b45309}i.free{background:#cbd5e1;border-color:#cbd5e1}
.end{break-inside:avoid;display:grid;grid-template-columns:1fr 1.15fr;gap:24px;align-items:end;margin-top:6px}.money td{border-bottom:1px solid #dbe2ee;background:none!important}.money td:last-child{width:120px;text-align:right;font-weight:600}.money .last td{color:#0e1b3d;font-size:12.5pt;font-weight:700;border-top:2px solid #0e1b3d;border-bottom:2px solid #0e1b3d;padding:9px 8px}
.sign{display:grid;gap:34px;padding-top:30px}.sign div{border-top:1.2px solid #0f172a;padding-top:4px;font-size:10pt}.note{white-space:pre-line;margin:0 0 14px;padding:10px 14px;border-left:4px solid #dc2626;background:#f5f7fc;break-inside:avoid}
@media screen{body{max-width:794px;margin:auto;padding:38px}}
</style></head><body>
<header><img src="${escapeHtml(options.logo)}" alt=""><div><div class="name">RILLCOD <em>TECHNOLOGIES</em></div><div>Coding, robotics and AI for schools</div></div><div class="reach">${escapeHtml(brandContact.phoneShort)}<br>${escapeHtml(brandContact.email)}<br>www.rillcod.com</div></header>
<div class="rule"><span></span><span></span></div>
<div class="title"><div><h1>${escapeHtml(data.schoolName)}</h1><p>${choice.who === 'all' ? 'Rillcod class payments' : `Rillcod class payments: ${WHO_WORDS[choice.who].toLowerCase()}`}</p></div><div class="when"><b>${escapeHtml(data.term.label)}</b><br>${escapeHtml(options.date)}</div></div>
<div class="sum"><div><div class="big">${t.paid} of ${payers}</div><div class="say">learners have paid</div><div class="bar"><span style="width:${share(t.paid)}%;background:#1d4ed8"></span><span style="width:${share(t.part)}%;background:#d97706"></span></div><div class="key"><span><b>${t.paid}</b> paid</span>${t.part ? `<span><b>${t.part}</b> in part</span>` : ''}<span><b>${t.none}</b> not yet</span></div></div>
${choice.sharing ? `<div><div class="big">${naira(t.received)}</div><div class="say">received</div><div class="bar"><span style="flex:${t.rillcod};background:#1d4ed8"></span><span style="flex:${t.school};background:#94a3b8"></span></div><div class="key"><span>Rillcod <b>${naira(t.rillcod)}</b></span><span>School <b>${naira(t.school)}</b></span></div></div>` : ''}</div>
${classes.map((c) => table(shortClass(c.name), c.people.map((p, i) => row(p.name, i + 1, p.payments, p.state, '', p.reach)).join(''), choice.who === 'all' ? `${c.people.filter((p) => p.state === 'paid').length} of ${c.people.filter((p) => p.state !== 'free').length} paid` : `${c.people.length} learner${c.people.length === 1 ? '' : 's'}`)).join('')}
${loose.length ? table('Paid, not on a class list yet', loose.map((n, i) => row(n.name, i + 1, [n.payment], 'paid', n.classLabel)).join(''), `${loose.length}`) : ''}
${choice.note.trim() ? `<p class="note">${escapeHtml(choice.note.trim())}</p>` : ''}
${choice.sharing || choice.sign ? `<div class="end"><div>${choice.sign ? '<div class="sign"><div>For the school: name, sign and date</div><div>For Rillcod Technologies: name, sign and date</div></div>' : ''}</div><div>${choice.sharing ? `<table class="money"><tbody>${money.map(([a, b]) => `<tr><td>${escapeHtml(a)}</td><td>${b}</td></tr>`).join('')}<tr class="last"><td>${t.extra ? 'Rillcod to send to the school' : 'To send to Rillcod'}</td><td>${naira(t.extra || t.withSchool)}</td></tr></tbody></table>` : ''}</div></div>` : ''}
</body></html>`;
}
