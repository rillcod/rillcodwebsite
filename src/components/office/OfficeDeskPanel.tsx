'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { MONITORING_SYSTEM } from './types';
import { useOfficeOptional } from './OfficeContext';

const RESULT: Record<string, string> = { delivered: 'Delivered', read: 'Read', sent: 'Sent', queued: 'Waiting to send', failed: 'Failed', suppressed: 'Not sent' };
const CHANNEL: Record<string, string> = { email: 'Email', whatsapp: 'WhatsApp', in_app: 'In the app', push: 'Phone notification' };
const TONE = { good: 'border-emerald-500/40 bg-emerald-500/10', look: 'border-amber-500/40 bg-amber-500/10', bad: 'border-rose-500/40 bg-rose-500/10' };
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const OTHER = [
  ['Classes that need putting right', '/dashboard/academic#academic-exceptions'],
  ['Monitoring', '/dashboard/accountability'],
  ['Partnerships', '/dashboard/partnerships'],
  ['Classes', '/dashboard/classes'],
  ['Finance', '/dashboard/finance'],
] as const;

type Only = 'all' | 'mine' | 'nobody' | 'late' | 'failed';
type Props = { embedded?: boolean };

/** The first thing the office sees: who needs a person now, then what went out. */
export function OfficeDeskPanel({ embedded = false }: Props) {
  const office = useOfficeOptional();
  const [view, setView] = useState<'attention' | 'messages'>('attention');
  const [search, setSearch] = useState('');
  const [only, setOnly] = useState<Only>('all');
  const [shown, setShown] = useState(30);

  const data = office?.deskPayload ?? null;
  const summary = data?.summary ?? office?.summary;
  const meta = office?.snapshotMeta;

  const attention = useMemo(() => {
    const rows = data?.attention ?? [];
    const now = Date.now();
    return {
      all: rows,
      mine: data?.viewerId ? rows.filter((row) => row.assignedToId === data.viewerId) : [],
      nobody: rows.filter((row) => row.owner.includes('Not assigned')),
      late: rows.filter((row) => row.dueAt && new Date(row.dueAt).getTime() < now),
      failed: rows.filter((row) => row.openTarget === 'health'),
    };
  }, [data?.attention, data?.viewerId]);
  const list = attention[only].length || only === 'all' ? attention[only] : attention.all;

  const activity = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (data?.activity ?? []).filter((row) => {
      const text = `${row.person} ${row.item} ${row.kind} ${CHANNEL[row.channel] ?? row.channel} ${RESULT[row.result] ?? row.result}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [data?.activity, search]);

  const go = (href: string) => window.location.assign(href);
  const openHealth = () => go(MONITORING_SYSTEM);
  const openUnsent = () => go('/dashboard/accountability?tab=messages&view=fix');
  const openCases = () => (office ? office.setWorkspace('cases') : go('/dashboard/office?workspace=cases'));
  function openItem(row: { caseId: string | null; openTarget?: 'case' | 'health' | 'families' }) {
    if (row.openTarget === 'families') return go('/dashboard/parents');
    if (!row.caseId) return openUnsent();
    if (office) office.openCase(row.caseId);
    else go(`/dashboard/office?workspace=cases&id=${encodeURIComponent(row.caseId)}`);
  }

  const cards = summary ? [
    { label: 'Waiting for a person', value: summary.needsAttention, tone: summary.needsAttention ? TONE.look : TONE.good, open: () => setView('attention') },
    { label: 'Nobody is on it', value: summary.unassigned, tone: summary.unassigned ? TONE.look : TONE.good, open: openCases },
    { label: 'Messages that never left', value: summary.failedMessages, tone: summary.failedMessages ? TONE.bad : TONE.good, open: openUnsent },
    { label: 'Automatic work that stopped', value: summary.automationProblems, tone: summary.automationProblems ? TONE.bad : TONE.good, open: openHealth },
  ] : [];
  const filters: Array<[Only, string]> = [['all', 'All'], ['mine', 'Mine'], ['nobody', 'Nobody on it'], ['late', 'Late'], ['failed', 'Failed messages']];

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          {!embedded && <h1 className="text-xl font-bold text-foreground">Office desk</h1>}
          <p className="text-sm text-muted-foreground">
            {meta?.lastUpdatedAt ? `Checked at ${new Date(meta.lastUpdatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : 'Checking…'}
            {meta?.stale ? '. The numbers may be old' : ''}
          </p>
        </div>
        <button type="button" disabled={meta?.refreshing} onClick={() => void office?.refreshSnapshot()} className={PLAIN_BUTTON}>{meta?.refreshing ? 'Checking…' : 'Check again'}</button>
      </div>

      {meta?.error && <p role="alert" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-foreground">{meta.error}</p>}
      {meta?.loading && !data && <p className="text-sm text-muted-foreground">Loading…</p>}

      {summary && (
        <>
          <section aria-label="Today" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {cards.map((card) => (
              <button key={card.label} type="button" onClick={card.open} className={`rounded-2xl border p-4 text-left ${card.tone}`}>
                <span className="block text-2xl font-bold tabular-nums text-foreground sm:text-3xl">{card.value}</span>
                <span className="mt-1 block text-sm text-foreground">{card.label}</span>
              </button>
            ))}
          </section>

          <div role="group" aria-label="What to see" className="flex flex-wrap gap-2">
            {([['attention', 'What needs you'], ['messages', 'What went out']] as const).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}
                className={`min-h-11 rounded-xl border px-4 text-sm font-semibold ${view === key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted'}`}>{label}</button>
            ))}
          </div>

          {view === 'attention' && data && (
            <section className="overflow-hidden rounded-2xl border border-border bg-card">
              {attention.all.length > 5 && (
                <div role="group" aria-label="Which ones" className="flex flex-wrap gap-2 border-b border-border p-3">
                  {filters.filter(([key]) => key === 'all' || attention[key].length > 0).map(([key, label]) => (
                    <button key={key} type="button" aria-pressed={only === key} onClick={() => setOnly(key)}
                      className={`min-h-11 rounded-xl px-3 text-sm font-semibold ${only === key ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>{label} {attention[key].length}</button>
                  ))}
                </div>
              )}
              {list.length === 0 ? <p className="p-6 text-center font-semibold text-emerald-800 dark:text-emerald-300">Nothing is waiting for you.</p> : (
                <ul className="divide-y divide-border">
                  {list.map((row) => {
                    const late = row.dueAt && new Date(row.dueAt).getTime() < Date.now();
                    return (
                      <li key={row.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 text-sm text-foreground">
                          <p className="break-words text-base font-bold">{row.person}</p>
                          <p className="break-words">{row.item}</p>
                          <p className="mt-1 break-words"><b>To do:</b> {row.nextAction}</p>
                          <p className="mt-1 break-words text-muted-foreground">{row.reason}. {row.owner.includes('Not assigned') ? 'Nobody is on it' : `With ${row.owner}`}{row.restricted ? '. Private' : ''}</p>
                          {row.dueAt && <p className={late ? 'font-semibold text-destructive' : 'text-muted-foreground'}>{late ? 'Late since' : 'Due'} {when(row.dueAt)}</p>}
                        </div>
                        <button type="button" onClick={() => openItem(row)} className={`${MAIN_BUTTON} shrink-0`}>{row.caseId ? 'Open' : row.openTarget === 'families' ? 'Answer them' : 'Put it right'}</button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {view === 'messages' && data && (
            <section className="overflow-hidden rounded-2xl border border-border bg-card">
              <div className="space-y-2 border-b border-border p-3">
                <input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setShown(30); }} aria-label="Search what went out" placeholder="Find a name or message" className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground outline-none focus:border-primary" />
                <p className="text-sm text-muted-foreground">The newest {data.activity.length}. <Link href="/dashboard/accountability?tab=messages" className="inline-flex min-h-11 items-center font-semibold text-primary">See every message we sent</Link></p>
              </div>
              {activity.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{search ? 'Nothing matches those words.' : 'Nothing went out lately.'}</p> : (
                <ul className="divide-y divide-border">
                  {activity.slice(0, shown).map((row) => (
                    <li key={row.id} className="p-4 text-sm text-foreground">
                      <div className="flex items-start justify-between gap-3">
                        <p className="min-w-0 break-words font-bold">{row.person}</p>
                        <span className={`shrink-0 font-semibold ${row.result === 'failed' ? 'text-destructive' : row.result === 'suppressed' ? 'text-muted-foreground' : 'text-emerald-800 dark:text-emerald-300'}`}>{RESULT[row.result.toLowerCase()] ?? row.result}</span>
                      </div>
                      <p className="break-words">{row.item}</p>
                      {row.summary && <p className="mt-1 break-words text-muted-foreground">{row.summary}</p>}
                      <p className="mt-1 text-muted-foreground">{CHANNEL[row.channel] ?? row.channel}, {when(row.createdAt)}</p>
                      {row.link && <button type="button" onClick={() => { if (!office?.followOfficeLink(row.link!)) go(row.link!); }} className="min-h-11 font-semibold text-primary">Open</button>}
                    </li>
                  ))}
                </ul>
              )}
              {activity.length > shown && <div className="border-t border-border p-3 text-center"><button type="button" onClick={() => setShown((n) => n + 30)} className={PLAIN_BUTTON}>Show more ({activity.length - shown})</button></div>}
            </section>
          )}

          <nav aria-label="Other offices" className="flex flex-wrap gap-2">
            {OTHER.map(([label, href]) => <Link key={href} href={href} className={PLAIN_BUTTON}>{label}</Link>)}
          </nav>
        </>
      )}
    </div>
  );
}
