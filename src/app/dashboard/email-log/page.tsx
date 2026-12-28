'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { useAuth } from '@/contexts/auth-context';
import { needsALook, OUTCOME_WORDS, outcomeOf, reasonFor, type Outcome } from '@/lib/communication/plain-delivery';

type Row = {
  id: string; channel: string | null; recipient: string | null; provider: string | null; status: string | null; automated: boolean | null; kind: string | null;
  subject: string | null; error: string | null; settled_at: string | null; name: string | null; role: string | null; school: string | null;
  internal: boolean; can_send_again: boolean; sent_at: string | null; delivered_at: string | null; read_at: string | null; failed_at: string | null; created_at: string;
};
const API = '/api/admin/email-log';
const FIELD = 'min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground outline-none focus:border-primary';
const TIMES = [[30, 'Last 30 days'], [90, 'Last 90 days'], [0, 'All time']] as const;
const SHOW = 40;
const day = (iso: string) => new Date(iso).toLocaleString('en-NG', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const COLOUR: Record<Outcome, string> = {
  arrived: 'text-emerald-800 dark:text-emerald-300', opened: 'text-emerald-800 dark:text-emerald-300', waiting: 'text-muted-foreground',
  unsure: 'text-muted-foreground', failed: 'text-destructive', held: 'text-amber-800 dark:text-amber-300',
};
const channelName = (channel: string | null) => (channel === 'whatsapp' ? 'WhatsApp' : channel === 'sms' ? 'SMS' : channel === 'email' ? 'Email' : 'On their page');

/** What we sent, whether it arrived, and the few a person can put right. */
export default function MessagesSentPage() {
  const { profile, loading } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [unmatched, setUnmatched] = useState(0);
  const [complete, setComplete] = useState(true);
  const [days, setDays] = useState<number>(30);
  const [school, setSchool] = useState('');
  const [state, setState] = useState<Outcome | ''>('');
  const [search, setSearch] = useState('');
  const [most, setMost] = useState(SHOW);
  const [address, setAddress] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');

  const isOffice = profile?.role === 'admin';
  const load = useCallback(async () => {
    setProblem('');
    try {
      const res = await fetch(`${API}?days=${days}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'The messages did not load. Please try again.');
      setRows(json.rows ?? []); setUnmatched(json.unmatched_receipts ?? 0); setComplete(json.ledger_ready !== false);
    } catch (cause) { setProblem(cause instanceof Error ? cause.message : 'The messages did not load. Please try again.'); }
  }, [days]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- opens the list
  useEffect(() => { if (isOffice) void load(); }, [isOffice, load]);

  const all = useMemo(() => rows ?? [], [rows]);
  const schools = useMemo(() => [...new Set(all.map((r) => r.school).filter(Boolean))].sort() as string[], [all]);
  const inSchool = useMemo(() => all.filter((r) => !school || r.school === school), [all, school]);
  const look = useMemo(() => needsALook(inSchool), [inSchool]);
  const counts = useMemo(() => {
    const out: Record<Outcome, number> = { arrived: 0, opened: 0, waiting: 0, unsure: 0, failed: 0, held: 0 };
    for (const r of inSchool) out[outcomeOf(r)] += 1;
    return out;
  }, [inSchool]);
  const list = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return inSchool.filter((r) => (!state || outcomeOf(r) === state) && words.every((w) => `${r.name ?? ''} ${r.recipient ?? ''} ${r.subject ?? ''}`.toLowerCase().includes(w)));
  }, [inSchool, search, state]);

  const act = async (row: Row, what: 'send' | 'address' | 'leave') => {
    setBusy(row.id); setProblem(''); setNote('');
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ do: what, id: row.id, ...(what === 'leave' ? {} : { to: address[row.id] || row.recipient }) }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'That did not work. Please try again.');
      setNote(`${row.name || row.recipient}: ${json.message}`);
      await load();
    } catch (cause) { setProblem(`${row.name || row.recipient}: ${cause instanceof Error ? cause.message : 'That did not work.'}`); } finally { setBusy(''); }
  };
  const save = () => {
    // A leading = + - @ would run as a sum in Excel.
    const cell = (value: unknown) => { const text = String(value ?? ''); return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`; };
    const csv = [['Date', 'How', 'Name', 'Sent to', 'School', 'Subject', 'What happened', 'Why'], ...list.map((r) => { const out = outcomeOf(r); return [day(r.created_at), channelName(r.channel), r.name, r.recipient, r.school, r.subject, OUTCOME_WORDS[out], ['failed', 'held'].includes(out) ? reasonFor(r).why : '']; })].map((line) => line.map(cell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv' })), a = document.createElement('a');
    a.href = url; a.download = 'Messages we sent.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  if (loading || !profile) return <p className="p-6 text-sm text-muted-foreground">Opening…</p>;
  if (!isOffice) return <p className="p-6 text-sm text-muted-foreground">Only the office can open this page.</p>;

  const Number = ({ n, label, tone }: { n: number; label: string; tone: string }) => <div className={`rounded-2xl border p-3 ${tone}`}><p className="text-2xl font-bold tabular-nums">{n.toLocaleString('en-NG')}</p><p className="text-sm">{label}</p></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 text-foreground">
      <h1 className="text-xl font-bold">Messages we sent</h1>
      <div className="grid gap-2 sm:grid-cols-2">
        <select aria-label="Time" className={FIELD} value={days} onChange={(event) => { setRows(null); setMost(SHOW); setDays(+event.target.value); }}>{TIMES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        {schools.length > 1 && <select aria-label="School" className={FIELD} value={school} onChange={(event) => { setSchool(event.target.value); setMost(SHOW); }}><option value="">All schools</option>{schools.map((name) => <option key={name}>{name}</option>)}</select>}
      </div>
      {note && <p role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm font-semibold">{note}</p>}
      {problem && <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm">{problem}{!rows && <button type="button" className={PLAIN_BUTTON} onClick={() => void load()}>Try again</button>}</div>}
      {!complete && <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">Some details did not load, so a name or a school may be missing. Open the page again in a minute.</p>}
      {!rows ? !problem && <p className="text-sm text-muted-foreground">Loading…</p> : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Number n={counts.arrived + counts.opened} label="Arrived" tone="border-emerald-500/40 bg-emerald-500/10" />
            <Number n={counts.waiting + counts.unsure} label="Sent, no answer back" tone="border-sky-500/40 bg-sky-500/10" />
            <Number n={counts.failed} label="Did not arrive" tone="border-rose-500/40 bg-rose-500/10" />
            <Number n={counts.held} label="Held back, not sent" tone="border-amber-500/40 bg-amber-500/10" />
          </div>

          <section className="overflow-hidden rounded-2xl border border-border bg-card">
            <h2 className="border-b border-border px-4 py-3 text-sm font-bold">{look.length ? `${look.length} to put right` : 'Nothing to put right'}</h2>
            <ul className="divide-y divide-border">
              {look.map((row) => {
                const { why, fix } = reasonFor(row), typed = address[row.id] ?? '', changed = !!typed.trim() && typed.trim().toLowerCase() !== String(row.recipient).toLowerCase();
                return (
                  <li key={row.id} className="space-y-2 p-4 text-sm">
                    <div>
                      <p className="break-words font-semibold">{row.name ?? row.recipient}{row.school ? `, ${row.school}` : ''}</p>
                      <p className="break-words text-muted-foreground">{row.name && `${row.recipient}. `}{row.subject || 'Email'}, {day(row.created_at)}{row.earlier ? `, and ${row.earlier} before it` : ''}</p>
                      <p className="mt-1">{why}</p>
                    </div>
                    {fix === 'address' && <label className="block font-medium">Right email address<input type="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${FIELD} mt-1`} value={typed} placeholder={row.recipient ?? ''} onChange={(event) => setAddress({ ...address, [row.id]: event.target.value })} /></label>}
                    <div className="flex flex-wrap gap-2">
                      {row.can_send_again && (fix === 'again' || changed) && <button type="button" disabled={!!busy} className={MAIN_BUTTON} onClick={() => void act(row, 'send')}>{busy === row.id ? 'Sending…' : changed ? 'Send it to this address' : 'Send again'}</button>}
                      {fix === 'address' && !row.can_send_again && <button type="button" disabled={!!busy || !changed} className={MAIN_BUTTON} onClick={() => void act(row, 'address')}>{busy === row.id ? 'Saving…' : 'Save the right address'}</button>}
                      <button type="button" disabled={!!busy} className={PLAIN_BUTTON} onClick={() => void act(row, 'leave')}>Leave it</button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="space-y-2 border-b border-border p-3">
              <div className="flex items-center justify-between gap-2"><h2 className="text-sm font-bold">All messages ({list.length.toLocaleString('en-NG')})</h2><button type="button" disabled={!list.length} className={PLAIN_BUTTON} onClick={save}>Save as Excel</button></div>
              <div className="grid gap-2 sm:grid-cols-2">
                <input type="search" aria-label="Find a message" placeholder="Find a name, address or subject" className={FIELD} value={search} onChange={(event) => { setSearch(event.target.value); setMost(SHOW); }} />
                <select aria-label="What happened" className={FIELD} value={state} onChange={(event) => { setState(event.target.value as Outcome | ''); setMost(SHOW); }}><option value="">Anything</option>{(Object.keys(OUTCOME_WORDS) as Outcome[]).filter((key) => counts[key]).map((key) => <option key={key} value={key}>{OUTCOME_WORDS[key]} ({counts[key]})</option>)}</select>
              </div>
            </div>
            {list.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No message here.</p> : (
              <ul className="divide-y divide-border">
                {list.slice(0, most).map((row) => {
                  const out = outcomeOf(row);
                  return (
                    <li key={row.id} className="px-4 py-3 text-sm">
                      <div className="flex items-start justify-between gap-3"><p className="min-w-0 break-words font-semibold">{row.name || row.recipient || 'Nobody named'}</p><p className={`shrink-0 font-semibold ${COLOUR[out]}`}>{OUTCOME_WORDS[out]}</p></div>
                      <p className="break-words">{row.subject || channelName(row.channel)}</p>
                      <p className="break-words text-muted-foreground">{channelName(row.channel)}{row.name && row.recipient ? ` to ${row.recipient}` : ''}, {day(row.created_at)}{row.automated ? ', sent by the system' : ''}</p>
                      {(out === 'failed' || out === 'held') && <p className="mt-1">{reasonFor(row).why}{row.settled_at ? ' Put right.' : ''}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
            {list.length > most && <button type="button" className="min-h-12 w-full border-t border-border text-sm font-semibold text-primary hover:bg-muted" onClick={() => setMost(most + 100)}>Show more ({(list.length - most).toLocaleString('en-NG')} left)</button>}
          </section>
          {unmatched > 0 && <p className="text-sm text-muted-foreground">{unmatched} answers from the mail company are awaiting a message link. They are kept, and nothing is lost.</p>}
        </>
      )}
    </div>
  );
}
