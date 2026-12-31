'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FIELD, naira } from '@/components/finance/who-paid/WhoPaidSheets';
import { PLAIN_BUTTON } from '@/components/people/PeopleList';
import { fetchActionJson } from '@/lib/async-timeout';
import type { Watched } from '@/lib/finance/who-paid';

const AT_ONCE = 6;
type Start = { schools: Array<{ id: string; name: string }>; now: string; terms: Array<{ key: string; label: string }> };
/** The last answer, kept while the app is open, so coming back shows it at once and it is checked quietly. */
const last: { start: Start | null; rows: Map<string, Watched[]> } = { start: null, rows: new Map() };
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
  const [start, setStart] = useState<Start | null>(() => last.start);
  const [term, setTerm] = useState('');
  const [rows, setRows] = useState<Watched[]>(() => (last.start && last.rows.get(last.start.now)) || []);
  const [reading, setReading] = useState(true);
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
    setError(''); setReading(true);
    if (term) setRows(last.rows.get(term) ?? []);
    try {
      const first: Start = await get({ schools: '1' });
      if (mine !== turn.current) return;
      const wanted = term || first.now;
      last.start = first; setStart(first);
      // All the schools are asked for together and shown together, so a total on the page is always the whole total.
      const parts: string[] = [];
      for (let i = 0; i < first.schools.length; i += AT_ONCE) parts.push(first.schools.slice(i, i + AT_ONCE).map((s) => s.id).join(','));
      const all = (await Promise.all(parts.map((watch) => get({ watch, term: wanted })))).flatMap((part) => part.rows as Watched[]);
      if (mine !== turn.current) return;
      last.rows.set(wanted, all); setRows(all); setReading(false);
    } catch (cause) { if (mine === turn.current) { setReading(false); setError(cause instanceof Error ? cause.message : 'The payments could not be opened. Please try again.'); } }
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
      const next = rows.map((r) => (r.id === id ? { ...r, weekly: null } : r));
      setRows(next); last.rows.set(term || start?.now || '', next);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'This was not stopped. Please try again.'); } finally { setStopping(''); }
  };
  const silent = active.filter((r) => !r.received && !r.paid).length;

  return (
    <div className="space-y-4">
      <section className="rounded-2xl sm:rounded-3xl border border-border bg-card p-4 text-foreground sm:p-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-muted-foreground">All schools</p>
            <h2 className="mt-1 text-2xl font-bold leading-tight sm:text-5xl">{rows.length ? `${sum((r) => r.paid)} of ${sum((r) => r.payers)} have paid` : reading ? 'Adding up…' : 'Nothing to show'}</h2>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            {start && start.schools.length > 0 && (
              <select
                aria-label="Open a school"
                value=""
                onChange={(e) => { if (e.target.value) onOpen(e.target.value, term); }}
                className="min-h-11 w-full rounded-xl border border-primary/50 bg-background px-3 text-base font-semibold text-foreground sm:w-56 sm:text-sm"
              >
                <option value="">Choose a school…</option>
                {start.schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            )}
            {start && <select aria-label="Term" value={term || start.now} onChange={(e) => setTerm(e.target.value)} className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base font-semibold text-foreground sm:w-auto sm:text-sm">{start.terms.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select>}
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:mt-5 sm:grid-cols-3 sm:gap-4">
          <div className="rounded-xl border border-border/70 bg-muted/30 p-3"><dt className="text-xs sm:text-sm text-muted-foreground">Received</dt><dd className="mt-0.5 break-words text-lg font-bold tabular-nums sm:text-2xl">{rows.length ? naira(sum((r) => r.received)) : '…'}</dd></div>
          <div className="rounded-xl border border-border/70 bg-muted/30 p-3"><dt className="text-xs sm:text-sm text-muted-foreground">Still with schools</dt><dd className="mt-0.5 break-words text-lg font-bold tabular-nums sm:text-2xl">{rows.length ? naira(sum((r) => r.withSchool)) : '…'}</dd></div>
          <div className="col-span-2 rounded-xl border border-border/70 bg-muted/30 p-3 sm:col-span-1"><dt className="text-xs sm:text-sm text-muted-foreground">Schools with nothing written</dt><dd className="mt-0.5 text-lg font-bold tabular-nums sm:text-2xl">{rows.length ? silent : '…'}</dd></div>
        </dl>
        {reading && rows.length > 0 && <p role="status" className="mt-4 text-sm text-muted-foreground">Checking for new payments…</p>}
      </section>
      <div className={children ? 'grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start' : ''}>
      <div className="min-w-0 space-y-4">
      {error && <p role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 font-semibold text-foreground">{error}<button type="button" className={PLAIN_BUTTON} onClick={() => void load()}>Try again</button></p>}
      <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input type="search" aria-label="Find a school" placeholder="Find a school" value={find} onChange={(e) => setFind(e.target.value)} className={`${FIELD} sm:flex-1`} />
          <select aria-label="Order" value={order} onChange={(e) => setOrder(e.target.value as Order)} className={`${FIELD} sm:w-64`}><option value="money">Most money still with the school</option><option value="unpaid">Most learners not yet paid</option><option value="old">Longest without a record</option><option value="name">By name</option></select>
        </div>
        {!shown.length && (reading || !uncounted.length) && <p className="py-10 text-center text-foreground">{reading ? 'Opening…' : 'No school matches.'}</p>}
        <ul className="mt-3 divide-y divide-border">
          {shown.map((r) => (
            <li key={r.id} className="py-3 first:pt-1 last:pb-1">
              <div className="grid gap-x-5 gap-y-2.5 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_9rem] md:items-center">
                <div className="flex items-start justify-between gap-3 md:block min-w-0">
                  <div className="min-w-0">
                    <button type="button" onClick={() => onOpen(r.id, term)} className="block text-left break-words text-base font-bold text-foreground hover:text-primary">
                      {r.name}
                    </button>
                    <span className="block text-xs sm:text-sm text-muted-foreground">{r.last ? `Last written by ${r.last.name}, ${day(r.last.on)}` : r.received || r.paid ? 'Written before names were kept' : 'Nothing written yet'}</span>
                    {flags(r).length > 0 && <span className="mt-0.5 block text-xs sm:text-sm font-semibold text-amber-900 dark:text-amber-300">{flags(r).join('. ')}</span>}
                  </div>
                  <div className="shrink-0 text-right md:hidden">
                    <span className="block text-base font-bold tabular-nums text-foreground">{naira(r.withSchool)}</span>
                    <span className="block text-[11px] text-muted-foreground">with school</span>
                  </div>
                </div>
                <div className="min-w-0">
                  <span className="block text-xs sm:text-sm font-semibold tabular-nums text-foreground">{r.paid} of {r.payers} paid</span>
                  <span aria-hidden className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-muted"><span style={{ width: `${r.payers ? (r.paid / r.payers) * 100 : 0}%` }} className="bg-blue-700 dark:bg-blue-400" /><span style={{ width: `${r.payers ? (r.part / r.payers) * 100 : 0}%` }} className="bg-amber-600 dark:bg-amber-400" /></span>
                </div>
                <div className="hidden md:block md:text-right">
                  <span className="text-lg font-bold tabular-nums text-foreground">{naira(r.withSchool)}</span>
                  <span className="block text-sm text-muted-foreground">still with the school</span>
                </div>
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                <button type="button" onClick={() => onOpen(r.id, term)} className="min-h-11 rounded-xl border border-border bg-background px-3 text-xs sm:text-sm font-semibold text-foreground hover:bg-muted">
                  Learners
                </button>
                <button type="button" aria-label={`Settlement and papers, ${r.name}`} onClick={() => onOpen(r.id, term, 'papers')} className="min-h-11 rounded-xl border border-primary/40 bg-primary/10 px-3 text-xs sm:text-sm font-semibold text-primary hover:bg-primary/15">
                  Settlement &amp; papers
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      {uncounted.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h3 className="font-bold text-foreground">Not counted yet ({uncounted.length})</h3>
          <p className="text-sm text-muted-foreground">These schools have nobody marked as here in this term, so they are not in the numbers above.</p>
          <ul className="mt-2 divide-y divide-border">{uncounted.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <span className="min-w-0"><span className="block break-words font-semibold text-foreground">{r.name}</span><span className="block text-sm text-muted-foreground">{r.unchecked ? `${plural(r.unchecked, 'name', 'names')} from last session. Nobody has said who is still here.` : 'No learners on a class list'}</span></span>
              <span className="flex flex-wrap gap-2 shrink-0">{r.unchecked > 0 && <Link href={`/dashboard/classes?school=${encodeURIComponent(r.name)}`} className={PLAIN_BUTTON}>Say who is here</Link>}<button type="button" className={PLAIN_BUTTON} aria-label={`Open ${r.name}`} onClick={() => onOpen(r.id, term)}>Open</button></span>
            </li>
          ))}</ul>
        </section>
      )}
      {weekly.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <h3 className="font-bold text-foreground">Weekly emails are going to {weekly.length === 1 ? 'one school' : `${weekly.length} schools`}</h3>
          <ul className="divide-y divide-border">{weekly.map((r) => <li key={r.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"><span className="min-w-0 break-words text-foreground"><span className="font-semibold">{r.name}</span>{typeof r.weekly === 'object' && r.weekly && <span className="block text-sm text-muted-foreground">Turned on by {r.weekly.name}, {day(r.weekly.on)}</span>}</span><button type="button" className={`${PLAIN_BUTTON} shrink-0 self-start sm:self-auto`} disabled={!!stopping} onClick={() => void stop(r.id)}>{stopping === r.id ? 'Stopping…' : 'Stop'}</button></li>)}</ul>
          <Link href="/dashboard/office" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary">Control all automatic messages</Link>
        </section>
      )}
      </div>
      {children && <div className="min-w-0">{children}</div>}
      </div>
    </div>
  );
}
