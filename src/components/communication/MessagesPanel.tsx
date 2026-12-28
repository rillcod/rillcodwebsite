'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { countOutcomes, kindOf, needsALook, OUTCOME_WORDS, outcomeOf, reasonFor, type Outcome } from '@/lib/communication/plain-delivery';
import { UnsentMessages } from './UnsentMessages';
import { channelName, FIELD, moment, SentMessages, type SentRow as Row } from './SentMessages';

const API = '/api/admin/email-log';
const TIMES = [[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days'], [0, 'All time']] as const;
type View = 'fix' | 'sent' | 'people';
/** The four coloured cards. Together they hold every message, once each. */
const CARDS: Array<{ key: string; label: string; holds: Outcome[]; tone: string }> = [
  { key: 'arrived', label: 'Arrived', holds: ['arrived', 'opened'], tone: 'border-emerald-500/40 bg-emerald-500/10' },
  { key: 'waiting', label: 'Sent, no answer back', holds: ['waiting', 'unsure'], tone: 'border-sky-500/40 bg-sky-500/10' },
  { key: 'failed', label: 'Did not arrive', holds: ['failed'], tone: 'border-rose-500/40 bg-rose-500/10' },
  { key: 'held', label: 'Not sent', holds: ['held'], tone: 'border-amber-500/40 bg-amber-500/10' },
];

/** What we sent, whether it arrived, and the few a person can put right. */
export default function MessagesPanel() {
  const { profile, loading } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [unsent, setUnsent] = useState(0);
  const [unmatched, setUnmatched] = useState(0);
  const [complete, setComplete] = useState(true);
  const [days, setDays] = useState<number>(30);
  const [school, setSchool] = useState('');
  const [card, setCard] = useState('');
  const [kind, setKind] = useState('');
  const [channel, setChannel] = useState('');
  const [view, setView] = useState<View>(useSearchParams().get('view') === 'fix' ? 'fix' : 'sent');
  const [search, setSearch] = useState('');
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
  const kinds = useMemo(() => [...inSchool.reduce((sum, r) => sum.set(kindOf(r), (sum.get(kindOf(r)) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]), [inSchool]);
  const channels = useMemo(() => [...new Set(inSchool.map((r) => r.channel ?? ''))].sort(), [inSchool]);
  // Every choice but the coloured cards, so the cards always say how the messages on show fared.
  const chosen = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return inSchool.filter((r) => (!kind || kindOf(r) === kind) && (!channel || (r.channel ?? '') === channel) && words.every((w) => `${r.name ?? ''} ${r.recipient ?? ''} ${r.subject ?? ''} ${kindOf(r)}`.toLowerCase().includes(w)));
  }, [inSchool, kind, channel, search]);
  const counts = useMemo(() => countOutcomes(chosen), [chosen]);
  const list = useMemo(() => { const holds = CARDS.find((one) => one.key === card)?.holds; return holds ? chosen.filter((r) => holds.includes(outcomeOf(r))) : chosen; }, [chosen, card]);
  const look = useMemo(() => needsALook(inSchool), [inSchool]);
  const whatsappHeld = useMemo(() => list.filter((r) => r.channel === 'whatsapp' && outcomeOf(r) === 'held').length, [list]);
  const narrowed = !!(card || kind || channel || search || school);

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
    const csv = [['Date', 'How', 'About', 'Name', 'Sent to', 'School', 'Subject', 'What happened', 'Why', 'Email service'], ...list.map((r) => { const out = outcomeOf(r); return [r.created_at.slice(0, 16).replace('T', ' '), channelName(r.channel), kindOf(r), r.name, r.recipient, r.school, r.subject, OUTCOME_WORDS[out], ['failed', 'held'].includes(out) ? reasonFor(r).why : '', r.provider]; })].map((line) => line.map(cell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv' })), a = document.createElement('a');
    a.href = url; a.download = 'Messages we sent.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  if (loading || !profile) return <p className="p-6 text-sm text-muted-foreground">Opening…</p>;
  if (!isOffice) return <p className="p-6 text-sm text-muted-foreground">Only the office can open this page.</p>;

  return (
    <div className="space-y-4 text-foreground">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold">Messages we sent</h2>
          <p className="text-sm text-muted-foreground">Who we wrote to, whether it reached them, and what to put right.</p>
        </div>
        <select aria-label="Time" className={`${FIELD} sm:w-44`} value={days} onChange={(event) => { setRows(null); setDays(+event.target.value); }}>{TIMES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      </div>
      {note && <p role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm font-semibold">{note}</p>}
      {problem && <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm">{problem}{!rows && <button type="button" className={PLAIN_BUTTON} onClick={() => void load()}>Try again</button>}</div>}
      {!complete && <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">Some details did not load, so a name or a school may be missing. Open the page again in a minute.</p>}
      {!rows ? !problem && <p className="text-sm text-muted-foreground">Loading…</p> : (
        <>
          <div role="group" aria-label="What happened" className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            {CARDS.map((one) => (
              <button key={one.key} type="button" aria-pressed={card === one.key} onClick={() => { setCard(card === one.key ? '' : one.key); if (view === 'fix') setView('sent'); }}
                className={`rounded-2xl border p-3 text-left shadow-sm hover:border-primary sm:p-4 ${one.tone} ${card === one.key ? 'ring-2 ring-primary' : ''}`}>
                <span className="block text-2xl font-bold tabular-nums sm:text-3xl">{one.holds.reduce((sum, key) => sum + counts[key], 0).toLocaleString('en-NG')}</span>
                <span className="block text-sm font-medium">{one.label}</span>
              </button>
            ))}
          </div>

          <div role="group" aria-label="How to look at them" className="grid grid-cols-3 gap-1.5 sm:flex">
            {([['sent', 'What we sent'], ['people', 'Each person'], ['fix', `Put right ${look.length + unsent}`]] as const).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)} className={`min-h-11 rounded-xl border px-2 text-sm font-semibold sm:px-5 ${view === key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:border-primary/50'}`}>{label}</button>
            ))}
          </div>

          {view !== 'fix' && <div className="grid grid-cols-2 gap-2 lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_auto]">
            <input type="search" aria-label="Find a message" placeholder="Name, address or subject" className={`${FIELD} col-span-2 lg:col-span-1`} value={search} onChange={(event) => setSearch(event.target.value)} />
            <select aria-label="About" className={FIELD} value={kind} onChange={(event) => setKind(event.target.value)}><option value="">About anything</option>{kinds.map(([name, n]) => <option key={name} value={name}>{name} ({n})</option>)}</select>
            <select aria-label="How it was sent" className={FIELD} value={channel} onChange={(event) => setChannel(event.target.value)}><option value="">Any way</option>{channels.map((key) => <option key={key} value={key}>{channelName(key || null)}</option>)}</select>
            <select aria-label="School" className={FIELD} value={school} onChange={(event) => setSchool(event.target.value)}><option value="">All schools</option>{schools.map((name) => <option key={name}>{name}</option>)}</select>
            <button type="button" disabled={!list.length} className={PLAIN_BUTTON} onClick={save}>Save as Excel</button>
          </div>}
          {narrowed && view !== 'fix' && <button type="button" className="min-h-11 text-sm font-semibold text-primary hover:underline" onClick={() => { setCard(''); setKind(''); setChannel(''); setSearch(''); setSchool(''); }}>Show every message</button>}
          {view !== 'fix' && whatsappHeld > 0 && <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">{whatsappHeld} WhatsApp message{whatsappHeld === 1 ? '' : 's'} did not go out, because WhatsApp has not approved us to send by itself yet. Until then, write to these people from your own WhatsApp.</p>}
          {view !== 'fix' && <SentMessages rows={list} view={view} />}

          <div hidden={view !== 'fix'}><UnsentMessages onCount={setUnsent} /></div>
          {view === 'fix' && <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            <h2 className="border-b border-border px-4 py-3 text-sm font-bold">{look.length ? 'These did not arrive, and nothing has reached the person since' : 'Every other message arrived, or was put right'}</h2>
            <ul className="divide-y divide-border">
              {look.map((row) => {
                const { why, fix } = reasonFor(row), typed = address[row.id] ?? '', changed = !!typed.trim() && typed.trim().toLowerCase() !== String(row.recipient).toLowerCase();
                return (
                  <li key={row.id} className="space-y-2 p-4 text-sm">
                    <div>
                      <p className="break-words font-semibold">{row.name ?? row.recipient}{row.school ? `, ${row.school}` : ''}</p>
                      <p className="break-words text-muted-foreground">{row.name && `${row.recipient}. `}{row.subject || 'Email'}, {moment(row.created_at)}{row.earlier ? `, and ${row.earlier} before it` : ''}</p>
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
          </section>}

          {unmatched > 0 && <p className="text-sm text-muted-foreground">{unmatched} answers from the mail company are awaiting a message link. They are kept, and nothing is lost.</p>}
        </>
      )}
    </div>
  );
}
