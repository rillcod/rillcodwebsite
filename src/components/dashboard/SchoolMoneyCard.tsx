'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { naira } from '@/components/finance/who-paid/WhoPaidSheets';
import { lastWatch, readWatched, withMoney, type WatchStart } from '@/components/finance/who-paid/watch-schools';
import type { Watched } from '@/lib/finance/who-paid';

export type InvoiceSums = Record<'late' | 'open' | 'paid', { count: number; amount: number }>;
const SHOWN = 5;
const INVOICES = '/dashboard/finance?workspace=invoices&ops=invoices';

/** Money from schools, once: fees this term from the same figures as the Fees page, then the invoices we sent. */
export function SchoolMoneyCard({ invoices }: { invoices: InvoiceSums | null }) {
  const [start, setStart] = useState<WatchStart | null>(() => lastWatch.start);
  const [rows, setRows] = useState<Watched[]>(() => (lastWatch.start && lastWatch.rows.get(lastWatch.start.now)) || []);
  const [reading, setReading] = useState(true);
  const [problem, setProblem] = useState('');

  const load = useCallback(async () => {
    setReading(true); setProblem('');
    try { const got = await readWatched(); setStart(got.start); setRows(got.rows); }
    catch (cause) { setProblem(cause instanceof Error ? cause.message : 'The payments could not be opened. Please try again.'); }
    finally { setReading(false); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the schools once, when the page opens
  useEffect(() => { void load(); }, [load]);

  const schools = withMoney(rows), sum = (of: (r: Watched) => number) => schools.reduce((n, r) => n + of(r), 0);
  const term = start?.terms.find((t) => t.key === start.now)?.label;
  const lines = invoices ? ([
    ['late', 'Past the pay-by day', 'text-rose-700 dark:text-rose-300'], ['open', 'Waiting, not late', 'text-foreground'], ['paid', 'Paid', 'text-emerald-800 dark:text-emerald-300'],
  ] as const).filter(([key]) => invoices[key].count > 0) : [];

  return (
    <section aria-label="Money from schools" className="min-w-0 rounded-2xl border border-border bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2">
        <h2 className="text-base font-bold text-foreground">Money from schools</h2>
        <Link href="/dashboard/finance?workspace=paid" className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-primary hover:underline">Open Fees</Link>
      </div>
      <div className="p-4">
        <p className="text-sm text-muted-foreground">Fees{term ? `, ${term}` : ' this term'}</p>
        <p className="text-2xl font-bold tabular-nums text-foreground">{schools.length ? `${sum((r) => r.paid)} of ${sum((r) => r.payers)} have paid` : reading ? 'Adding up…' : problem ? 'Not read' : 'No fees to show yet'}</p>
        {schools.length > 0 && (
          <dl className="mt-3 grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-emerald-500/10 p-3"><dt className="text-sm text-muted-foreground">Received</dt><dd className="break-words text-lg font-bold tabular-nums text-foreground">{naira(sum((r) => r.received))}</dd></div>
            <div className="rounded-xl bg-amber-500/10 p-3"><dt className="text-sm text-muted-foreground">Still with schools</dt><dd className="break-words text-lg font-bold tabular-nums text-foreground">{naira(sum((r) => r.withSchool))}</dd></div>
          </dl>
        )}
        {problem && <p role="alert" className="mt-2 flex flex-wrap items-center gap-x-3 text-sm text-foreground">{problem}<button type="button" onClick={() => void load()} className="min-h-11 font-semibold text-primary">Try again</button></p>}
        {schools.length > 0 && (
          <ul className="mt-3 divide-y divide-border border-t border-border">
            {schools.slice(0, SHOWN).map((r) => (
              <li key={r.id}>
                <Link href={`/dashboard/finance?workspace=paid&school=${r.id}`} className="block rounded-lg py-3 hover:bg-muted">
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0 break-words text-sm font-semibold text-foreground">{r.name}</span>
                    <span className="shrink-0 text-right text-sm tabular-nums text-muted-foreground">{r.paid} of {r.payers} paid</span>
                  </span>
                  <span aria-hidden className="mt-2 flex h-2 overflow-hidden rounded-full bg-muted"><span style={{ width: `${r.payers ? (r.paid / r.payers) * 100 : 0}%` }} className="bg-emerald-600" /><span style={{ width: `${r.payers ? (r.part / r.payers) * 100 : 0}%` }} className="bg-amber-500" /></span>
                  <span className="mt-1.5 block text-sm text-muted-foreground">{r.asks > 0 ? `${r.asks} ${r.asks === 1 ? 'family says it has' : 'families say they have'} paid` : r.payers > 0 && !r.priced ? 'No price set' : r.withSchool > 0 ? `${naira(r.withSchool)} still with the school` : r.received || r.paid ? 'Nothing left with the school' : 'Nothing written yet'}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {schools.length > SHOWN && <Link href="/dashboard/finance?workspace=paid" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary">See all {schools.length} schools</Link>}
      </div>
      {lines.length > 0 && (
        <div className="border-t border-border p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-foreground">Invoices we sent to schools</h3>
            <Link href={INVOICES} className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-primary hover:underline">Open invoices</Link>
          </div>
          <dl className="space-y-1.5">
            {lines.map(([key, words, tone]) => (
              <div key={key} className="flex items-baseline justify-between gap-3 text-sm"><dt className="text-muted-foreground">{words} ({invoices![key].count})</dt><dd className={`font-bold tabular-nums ${tone}`}>{naira(invoices![key].amount)}</dd></div>
            ))}
          </dl>
        </div>
      )}
    </section>
  );
}
