'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FIELD, naira } from '@/components/finance/who-paid/WhoPaidSheets';
import { PLAIN_BUTTON } from '@/components/people/PeopleList';
import { fetchActionJson } from '@/lib/async-timeout';
import type { Watched } from '@/lib/finance/who-paid';

const AT_ONCE = 6;
type Order = 'money' | 'unpaid' | 'old' | 'name';
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** What the office should look at in one school. */
const flags = (r: Watched) => [
  r.asks > 0 && plural(r.asks, 'family says it has paid', 'families say they have paid'), r.payers > 0 && !r.priced && 'No price set', r.names > 0 && plural(r.names, 'name not on a class list', 'names not on a class list'),
  r.twice > 0 && plural(r.twice, 'receipt number used twice', 'receipt numbers used twice'), r.noPhoto > 0 && plural(r.noPhoto, 'receipt has no photo', 'receipts have no photo'),
].filter((x): x is string => !!x);

/** Every school on one page: who has paid, what the school is holding, and who wrote it down last. */
export function PaymentsWatch({ onOpen, children }: { onOpen: (school: string, term: string, view?: 'papers') => void; /** What needs doing, beside the schools. */ children?: ReactNode }) {
  const [start, setStart] = useState<{ schools: Array<{ id: string; name: string }>; now: string; terms: Array<{ key: string; label: string }> } | null>(null);
  const [term, setTerm] = useState('');
  const [rows, setRows] = useState<Watched[]>([]);
  const [left, setLeft] = useState(0);
  const [error, setError] = useState('');
  const [find, setFind] = useState('');
  const [order, setOrder] = useState<Order>('money');
  const [stopping, setStopping] = useState('');
  const turn = useRef(0);

  const get = async (params: Record<string, string>) => {
    const { response, data } = await fetchActionJson<{ data?: any; error?: string }>(`/api/finance/who-paid?${new URLSearchParams(params)}`, {}, undefined, 45_000);
    if (!response.ok || !data.data) throw new Error(data.error || 'The payments could not be opened. Please try again.');
    return data.data;
  };
  const load = useCallback(async () => {
    const mine = ++turn.current;
    setError('');
    try {
      const first = await get({ schools: '1' });
      if (mine !== turn.current) return;
      const wanted = term || first.now;
      setStart(first); setRows([]); setLeft(first.schools.length);
      // A few schools at a time, so the page fills quickly however many there are.
      for (let i = 0; i < first.schools.length; i += AT_ONCE) {
        const some = first.schools.slice(i, i + AT_ONCE);
        const next = await get({ watch: some.map((s: { id: string }) => s.id).join(','), term: wanted });
        if (mine !== turn.current) return;
        setRows((v) => [...v, ...next.rows]); setLeft(first.schools.length - i - some.length);
      }
    } catch (cause) { if (mine === turn.current) setError(cause instanceof Error ? cause.message : 'The payments could not be opened. Please try again.'); }
  }, [term]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the schools again when the term changes
  useEffect(() => { void load(); return () => { turn.current++; }; }, [load]);

  const active = useMemo(() => rows.filter((r) => r.payers > 0 || r.received > 0), [rows]);
  const shown = useMemo(() => {
    const words = find.trim().toLowerCase();
    return active.filter((r) => r.name.toLowerCase().includes(words)).sort((a, b) => (order === 'money' ? b.withSchool - a.withSchool || (b.payers - b.paid) - (a.payers - a.paid) : order === 'unpaid' ? (b.payers - b.paid) - (a.payers - a.paid) : order === 'old' ? (a.last?.on ?? '').localeCompare(b.last?.on ?? '') : 0) || a.name.localeCompare(b.name));
  }, [active, find, order]);
  // A school with nobody to count is still named, with the reason, so it never seems to be gone.
  const uncounted = rows.filter((r) => !active.includes(r) && r.name.toLowerCase().includes(find.trim().toLowerCase())).sort((a, b) => b.unchecked - a.unchecked || a.name.localeCompare(b.name));
  const sum = (of: (r: Watched) => number) => active.reduce((n, r) => n + of(r), 0);
  const weekly = rows.filter((r) => r.weekly);
  const stop = async (id: string) => {
    setStopping(id); setError('');
    try {
      const { response, data } = await fetchActionJson<{ error?: string }>('/api/finance/who-paid', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ school: id, term: term || start?.now, do: 'weekly', on: false }) });
      if (!response.ok) throw new Error(data.error || 'This was not stopped. Please try again.');
      setRows((v) => v.map((r) => (r.id === id ? { ...r, weekly: null } : r)));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'This was not stopped. Please try again.'); } finally { setStopping(''); }
  };
  const silent = active.filter((r) => !r.received && !r.paid).length;

  return (
    <div className="space-y-4">
      <section className="rounded-3xl border border-border bg-card p-5 text-foreground sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div><p className="font-semibold text-muted-foreground">All schools</p><h2 className="mt-1 text-3xl font-bold leading-tight sm:text-5xl">{sum((r) => r.paid)} of {sum((r) => r.payers)} have paid</h2></div>
          {start && <select aria-label="Term" value={term || start.now} onChange={(e) => setTerm(e.target.value)} className="min-h-11 rounded-xl border border-border bg-background px-3 text-base font-semibold text-foreground sm:text-sm">{start.terms.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select>}
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3">
          <div><dt className="text-sm text-muted-foreground">Received</dt><dd className="text-2xl font-bold tabular-nums">{naira(sum((r) => r.received))}</dd></div>
          <div><dt className="text-sm text-muted-foreground">Still with schools</dt><dd className="text-2xl font-bold tabular-nums">{naira(sum((r) => r.withSchool))}</dd></div>
          <div><dt className="text-sm text-muted-foreground">Schools with nothing written</dt><dd className="text-2xl font-bold tabular-nums">{silent}</dd></div>
        </dl>
        {left > 0 && !error && <p role="status" className="mt-4 text-sm text-muted-foreground">Reading {left} more school{left === 1 ? '' : 's'}…</p>}
      </section>
      <div className={children ? 'grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start' : ''}>
      {children && <div className="min-w-0 lg:order-2">{children}</div>}
      <div className="min-w-0 space-y-4">
      {error && <p role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 font-semibold text-foreground">{error}<button type="button" className={PLAIN_BUTTON} onClick={() => void load()}>Try again</button></p>}
      <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input type="search" aria-label="Find a school" placeholder="Find a school" value={find} onChange={(e) => setFind(e.target.value)} className={`${FIELD} sm:flex-1`} />
          <select aria-label="Order" value={order} onChange={(e) => setOrder(e.target.value as Order)} className={`${FIELD} sm:w-64`}><option value="money">Most money still with the school</option><option value="unpaid">Most learners not yet paid</option><option value="old">Longest without a record</option><option value="name">By name</option></select>
        </div>
        {!shown.length && (left > 0 || !uncounted.length) && <p className="py-10 text-center text-foreground">{left ? 'Opening…' : 'No school matches.'}</p>}
        <ul className="mt-2 divide-y divide-border">
          {shown.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => onOpen(r.id, term)} className="grid w-full gap-x-6 gap-y-2 rounded-lg px-2 py-4 text-left hover:bg-muted/60 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_9rem] md:items-center">
                <span className="min-w-0"><span className="block break-words font-bold text-foreground">{r.name}</span><span className="block text-sm text-muted-foreground">{r.last ? `Last written by ${r.last.name}, ${day(r.last.on)}` : r.received || r.paid ? 'Written before names were kept' : 'Nothing written yet'}</span>{flags(r).length > 0 && <span className="block text-sm font-semibold text-amber-900 dark:text-amber-300">{flags(r).join('. ')}</span>}</span>
                <span className="min-w-0"><span className="block text-sm font-semibold tabular-nums text-foreground">{r.paid} of {r.payers} paid</span><span aria-hidden className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-muted"><span style={{ width: `${r.payers ? (r.paid / r.payers) * 100 : 0}%` }} className="bg-blue-700 dark:bg-blue-400" /><span style={{ width: `${r.payers ? (r.part / r.payers) * 100 : 0}%` }} className="bg-amber-600 dark:bg-amber-400" /></span></span>
                <span className="md:text-right"><span className="text-lg font-bold tabular-nums text-foreground">{naira(r.withSchool)}</span><span className="block text-sm text-muted-foreground">still with the school</span></span>
              </button>
              <button type="button" aria-label={`Settlement and papers, ${r.name}`} onClick={() => onOpen(r.id, term, 'papers')} className="mb-2 ml-2 min-h-11 text-sm font-semibold text-primary underline underline-offset-4 hover:no-underline">Settlement and papers</button>
            </li>
          ))}
        </ul>
      </section>
      {uncounted.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h3 className="font-bold text-foreground">Not counted yet ({uncounted.length})</h3>
          <p className="text-sm text-muted-foreground">These schools have nobody marked as here in this term, so they are not in the numbers above.</p>
          <ul className="mt-2 divide-y divide-border">{uncounted.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
              <span className="min-w-0"><span className="block break-words font-semibold text-foreground">{r.name}</span><span className="block text-sm text-muted-foreground">{r.unchecked ? `${plural(r.unchecked, 'name', 'names')} from last session. Nobody has said who is still here.` : 'No learners on a class list'}</span></span>
              <span className="flex flex-wrap gap-2">{r.unchecked > 0 && <Link href={`/dashboard/classes?school=${encodeURIComponent(r.name)}`} className={PLAIN_BUTTON}>Say who is here</Link>}<button type="button" className={PLAIN_BUTTON} aria-label={`Open ${r.name}`} onClick={() => onOpen(r.id, term)}>Open</button></span>
            </li>
          ))}</ul>
        </section>
      )}
      {weekly.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h3 className="font-bold text-foreground">Weekly emails are going to {weekly.length === 1 ? 'one school' : `${weekly.length} schools`}</h3>
          <ul className="divide-y divide-border">{weekly.map((r) => <li key={r.id} className="flex items-center justify-between gap-3 py-2"><span className="min-w-0 break-words text-foreground"><span className="font-semibold">{r.name}</span>{typeof r.weekly === 'object' && r.weekly && <span className="block text-sm text-muted-foreground">Turned on by {r.weekly.name}, {day(r.weekly.on)}</span>}</span><button type="button" className={PLAIN_BUTTON} disabled={!!stopping} onClick={() => void stop(r.id)}>{stopping === r.id ? 'Stopping…' : 'Stop'}</button></li>)}</ul>
          <Link href="/dashboard/office" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary">Control all automatic messages</Link>
        </section>
      )}
      </div>
      </div>
    </div>
  );
}
