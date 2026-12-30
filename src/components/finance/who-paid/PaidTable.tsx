'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { extractParentGrade } from '@/lib/billing/class-grouping';
import { downloadXlsxWorkbook } from '@/lib/finance/export-xlsx';
import { lastReminded, proofOf, sayPhone, type Payer, type Payment, type WhoPaidData } from '@/lib/finance/who-paid';
import { classParentsHref } from '@/lib/parents/class-parents';
import { shortClass } from '@/lib/timetable/class-times';

const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-NG')}`;
const day = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const gradeOf = (p: Payer) => (p.grade ? extractParentGrade(p.grade) : '');
const LINE = 'inline-flex min-h-11 items-center font-semibold text-primary lg:min-h-0';
type Room = { id: string | null; name: string; people: Payer[] };

/** Everyone who has paid, on one table: class, parent, receipt, and what the payment was checked with. */
export function PaidTable({ classes, staff, onOpen }: { classes: Room[]; staff: boolean; onOpen: (learner: Payer, payment: Payment) => void }) {
  const rows = classes.flatMap((c) => c.people.map((p) => ({ p, room: c })));
  const CELL = 'px-3 py-3 align-top';
  return (
    <div className="mt-4 overflow-hidden rounded-2xl border border-border">
      <table className="w-full text-left text-foreground max-lg:block">
        <thead className="bg-muted text-sm max-lg:sr-only"><tr><th className={CELL}>No.</th><th className={CELL}>Learner</th><th className={CELL}>Class</th>{staff && <th className={CELL}>Parent</th>}<th className={CELL}>Receipt</th><th className={CELL}>Date</th><th className={`${CELL} text-right`}>Amount</th><th className={CELL}>Checked with</th></tr></thead>
        <tbody className="divide-y divide-border max-lg:block">
          {rows.map(({ p, room }, i) => { const list = p.payments; return (
            <tr key={p.id} className="max-lg:grid max-lg:grid-cols-[minmax(0,1fr)_auto] max-lg:gap-x-3 max-lg:gap-y-1.5 max-lg:p-3.5 max-lg:[&>td]:p-0">
              <td className={`${CELL} tabular-nums text-muted-foreground max-lg:hidden`}>{i + 1}</td>
              <td className={`${CELL} min-w-0 font-semibold`}><span className="break-words">{p.name}</span><span className="block text-xs sm:text-sm font-normal text-muted-foreground">{shortClass(room.name)}</span></td>
              <td className={`${CELL} whitespace-nowrap font-semibold max-lg:text-right max-lg:text-xs`}>{gradeOf(p) || 'Not given'}</td>
              {staff && <td className={`${CELL} max-lg:col-span-2`}><ParentCell p={p} room={room} /></td>}
              <td className={`${CELL} max-lg:text-sm`}>{list.map((x, n) => (staff && x.uid && !x.withFees && !x.online ? <button key={x.uid ?? n} type="button" onClick={() => onOpen(p, x)} className="block min-h-11 text-left font-semibold text-primary lg:min-h-0">{x.receipt || 'Add number'}{x.date ? <span className="ml-2 text-xs font-normal text-muted-foreground lg:hidden">{day(x.date)}</span> : null}</button> : <span key={x.uid ?? n} className="block">{x.receipt || (x.withFees ? 'With school fees' : x.online ? 'Online' : '')}{x.date ? <span className="ml-2 text-xs text-muted-foreground lg:hidden">{day(x.date)}</span> : null}</span>))}{!list.length && (p.bySchool ? 'By the school' : '')}</td>
              <td className={`${CELL} whitespace-nowrap max-lg:hidden`}>{list.map((x, n) => <span key={x.uid ?? n} className="block">{day(x.date)}</span>)}</td>
              <td className={`${CELL} whitespace-nowrap text-right font-semibold tabular-nums`}>{list.some((x) => x.amount != null) ? naira(list.reduce((n, x) => n + (x.amount ?? 0), 0)) : ''}</td>
              <td className={`${CELL} max-lg:col-span-2 max-lg:text-xs max-lg:text-muted-foreground`}>{p.bySchool ? 'School invoice' : list.map((x, n) => <span key={x.uid ?? n} className={`block ${x.docSays || x.again ? 'font-semibold text-amber-900 dark:text-amber-300' : ''}`}>{proofOf(x)}{x.again ? `. This number is ${x.again}` : ''}{x.written ? `. Receipt says ${x.written}` : ''}</span>)}</td>
            </tr>
          ); })}
        </tbody>
      </table>
    </div>
  );
}

/** The parent's number, or the way to add one. */
function ParentCell({ p, room }: { p: Payer; room: Room }) {
  if (p.reach?.tel) return <><a href={`tel:+${p.reach.tel}`} className={`${LINE} whitespace-nowrap tabular-nums`}>{sayPhone(p.reach.tel)}</a>{p.reach.parent && <span className="text-sm text-muted-foreground max-lg:ml-2 lg:block">{p.reach.parent}</span>}</>;
  return <>{p.reach?.email && <span className="block text-sm text-muted-foreground">Email only</span>}{room.id ? <Link href={classParentsHref(room.id)} className={LINE}>Add number</Link> : !p.reach?.email && <span className="text-muted-foreground">No number</span>}</>;
}

/** Everyone with no payment yet, on one table: class, parent, what is left, the last message, and what to do next. */
export function UnpaidTable({ classes, grade, act }: { classes: Room[]; /** The class in school, or the way to give one. */ grade: (p: Payer) => ReactNode; act: (p: Payer) => ReactNode }) {
  const rows = classes.flatMap((c) => c.people.map((p) => ({ p, room: c })));
  const CELL = 'px-3 py-3 align-top';
  return (
    <div className="mt-4 overflow-hidden rounded-2xl border border-border">
      <table className="w-full text-left text-foreground max-lg:block">
        <thead className="bg-muted text-sm max-lg:sr-only"><tr><th className={CELL}>No.</th><th className={CELL}>Learner</th><th className={CELL}>Class</th><th className={CELL}>Parent</th><th className={`${CELL} text-right`}>Left to pay</th><th className={CELL}>Last message</th><th className={CELL}>Do</th></tr></thead>
        <tbody className="divide-y divide-border max-lg:block">
          {rows.map(({ p, room }, i) => { const paid = p.payments.reduce((n, x) => n + (x.amount ?? 0), 0), last = lastReminded(p.reach); return (
            <tr key={p.id} className="max-lg:grid max-lg:grid-cols-[minmax(0,1fr)_auto] max-lg:gap-x-3 max-lg:gap-y-1.5 max-lg:p-3.5 max-lg:[&>td]:p-0">
              <td className={`${CELL} tabular-nums text-muted-foreground max-lg:hidden`}>{i + 1}</td>
              <td className={`${CELL} min-w-0 font-semibold`}><span className="break-words">{p.name}</span><span className="block text-xs sm:text-sm font-normal text-muted-foreground">{shortClass(room.name)}</span></td>
              <td className={`${CELL} min-w-0 max-w-full font-semibold max-lg:text-right`}>{grade(p)}</td>
              <td className={`${CELL} min-w-0`}><ParentCell p={p} room={room} /></td>
              <td className={`${CELL} whitespace-nowrap text-right font-semibold tabular-nums`}>{p.fee > 0 ? naira(Math.max(0, p.fee - paid)) : ''}{paid > 0 && <span className="block text-xs font-normal text-muted-foreground">{naira(paid)} paid</span>}</td>
              <td className={`${CELL} max-lg:col-span-2 max-lg:text-xs max-lg:text-muted-foreground`}>{p.quiet ? 'Reminders stopped' : last ? `Reminded ${day(last)}` : 'No reminder yet'}</td>
              <td className={`${CELL} max-lg:col-span-2`}><span className="flex flex-wrap items-center gap-x-4 gap-y-1">{act(p)}</span></td>
            </tr>
          ); })}
        </tbody>
      </table>
    </div>
  );
}

/** The same table as an Excel file, with exactly the learners shown. */
export function saveExcel(data: WhoPaidData, classes: Room[], about: string, staff: boolean) {
  const rows = classes.flatMap((c) => c.people.map((p) => ({ p, room: c })));
  const paid = (p: Payer) => p.payments.reduce((n, x) => n + (x.amount ?? 0), 0);
  downloadXlsxWorkbook(`${[data.schoolName, data.term.label, about, 'payments'].filter(Boolean).join(' ').replace(/[^A-Za-z0-9]+/g, '-')}.xlsx`, [{
    name: 'Payments', title: data.schoolName, subtitle: [data.term.label, about].filter(Boolean).join(', '),
    headers: ['No.', 'Learner', 'Class', 'Rillcod class', 'Status', ...(staff ? ['Parent', 'Phone'] : []), 'Receipt', 'Date paid', 'Amount (₦)', 'Checked with'],
    rows: rows.map(({ p, room }, i) => [i + 1, p.name, gradeOf(p), shortClass(room.name), { paid: 'Paid', part: 'Part paid', none: 'Not yet', free: 'Does not pay' }[p.state], ...(staff ? [p.reach?.parent ?? '', p.reach?.tel ? sayPhone(p.reach.tel) : ''] : []), p.payments.map((x) => x.receipt || (x.withFees ? 'With school fees' : '')).filter(Boolean).join(', ') || (p.bySchool ? `School invoice ${p.bySchool}` : ''), p.payments.map((x) => day(x.date)).filter(Boolean).join(', '), paid(p) || null, p.bySchool ? 'School invoice' : p.payments.map(proofOf).join(', ')]),
    totalsRow: ['', 'Total', '', '', '', ...(staff ? ['', ''] : []), '', '', rows.reduce((n, r) => n + paid(r.p), 0), ''],
  }]);
}
