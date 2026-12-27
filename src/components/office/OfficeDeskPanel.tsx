'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useOfficeOptional } from './OfficeContext';

const resultLabel = (value: string) =>
  ({ delivered: 'Delivered', read: 'Read', sent: 'Sent', queued: 'Waiting to send', failed: 'Failed', suppressed: 'Not sent' }[value.toLowerCase()] || value);
const channelLabel = (value: string) =>
  ({ email: 'Email', whatsapp: 'WhatsApp', in_app: 'In the app', push: 'Phone notification' }[value.toLowerCase()] || value);

type Props = { embedded?: boolean };

export function OfficeDeskPanel({ embedded = false }: Props) {
  const office = useOfficeOptional();
  const [view, setView] = useState<'attention' | 'messages' | 'guide'>('attention');
  const [search, setSearch] = useState('');
  const [attentionFilter, setAttentionFilter] = useState<
    'all' | 'my_queue' | 'unassigned' | 'overdue' | 'failed_delivery'
  >('all');

  const data = office?.deskPayload ?? null;
  const summary = data?.summary ?? office?.summary;
  const duty = office?.duty;
  const snapshotMeta = office?.snapshotMeta;
  const loading = snapshotMeta?.loading && !data;

  const visibleActivity = useMemo(() => {
    const value = search.trim().toLowerCase();
    if (!value) return data?.activity || [];
    return (data?.activity || []).filter((row) =>
      `${row.person} ${row.item} ${row.kind} ${row.channel} ${row.result}`.toLowerCase().includes(value),
    );
  }, [data, search]);

  function openAttentionItem(row: { caseId: string | null; openTarget?: 'case' | 'health' | 'families' }) {
    if (row.openTarget === 'families') {
      window.location.assign('/dashboard/parents');
      return;
    }
    if (row.caseId) {
      if (office) office.openCase(row.caseId);
      else window.location.assign(`/dashboard/office?workspace=cases&id=${encodeURIComponent(row.caseId)}`);
      return;
    }
    if (office) office.setWorkspace('settings', 'health');
    else window.location.assign('/dashboard/office?workspace=settings&section=health');
  }

  function openRelated(href: string | null) {
    if (!href) return;
    if (office?.followOfficeLink(href)) return;
    window.location.assign(href);
  }

  const freshnessLabel = snapshotMeta?.lastUpdatedAt
    ? `Updated ${new Date(snapshotMeta.lastUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : snapshotMeta?.loading
      ? 'Loading counts…'
      : 'Not loaded yet';

  const attentionCounts = useMemo(() => {
    const rows = data?.attention ?? [];
    const now = Date.now();
    const viewerId = data?.viewerId;
    return {
      all: rows.length,
      my_queue: viewerId ? rows.filter((row) => row.assignedToId === viewerId).length : rows.length,
      unassigned: rows.filter((row) => row.owner.includes('Not assigned')).length,
      overdue: rows.filter((row) => row.dueAt && new Date(row.dueAt).getTime() < now).length,
      failed_delivery: rows.filter((row) => row.openTarget === 'health').length,
    };
  }, [data?.attention, data?.viewerId]);

  const filteredAttention = useMemo(() => {
    const rows = data?.attention ?? [];
    const now = Date.now();
    const viewerId = data?.viewerId;
    if (attentionFilter === 'all') return rows;
    if (attentionFilter === 'my_queue') {
      return viewerId ? rows.filter((row) => row.assignedToId === viewerId) : rows;
    }
    if (attentionFilter === 'unassigned') return rows.filter((row) => row.owner.includes('Not assigned'));
    if (attentionFilter === 'overdue') {
      return rows.filter((row) => row.dueAt && new Date(row.dueAt).getTime() < now);
    }
    return rows.filter((row) => row.openTarget === 'health');
  }, [attentionFilter, data?.attention, data?.viewerId]);

  return (
    <div className="min-w-0 space-y-4 sm:space-y-6">
      {!embedded ? (
        <header className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-black uppercase tracking-widest text-primary">Start here every day</p>
            <h1 className="text-3xl font-black">Office Desk</h1>
            <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
              See who needs help, what was sent, who owns each task, and whether the automatic office is working.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void office?.refreshSnapshot()}
            className="min-h-11 w-full shrink-0 touch-manipulation rounded-xl bg-primary px-4 py-2 text-sm font-black text-primary-foreground sm:w-auto"
          >
            Refresh the desk
          </button>
        </header>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            {duty ? (
              <p className="hidden break-words text-sm text-muted-foreground lg:block">
                On duty now: <span className="font-bold text-foreground">{duty.primaryName || 'Admin review'}</span>
                {' · '}
                {duty.available}/{duty.totalEligible} staff available
              </p>
            ) : null}
            <p className="text-sm text-muted-foreground">
              {freshnessLabel}{snapshotMeta?.stale ? ' · numbers may be old' : ''}{snapshotMeta?.refreshing ? ' · refreshing…' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void office?.refreshSnapshot()}
            className="min-h-11 shrink-0 touch-manipulation rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground"
          >
            Refresh
          </button>
        </div>
      )}

      {snapshotMeta?.error ? (
        <p role="alert" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">
          {snapshotMeta.error}
          {snapshotMeta.stale ? ' Counts below may be from an earlier refresh.' : ''}
        </p>
      ) : null}
      {loading && !data ? (
        <p className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          Preparing your office desk...
        </p>
      ) : null}

      {summary ? (
        <>
          <p className={embedded ? 'hidden' : 'text-[11px] font-bold text-muted-foreground'}>
            {snapshotMeta?.stale ? 'Stale counts — ' : ''}
            {freshnessLabel}
            {snapshotMeta?.refreshing ? ' · refreshing…' : ''}
          </p>
          <section className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => setView('attention')}
              className="min-h-11 touch-manipulation rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-left sm:p-5"
            >
              <p className="text-xs font-black uppercase text-amber-700 dark:text-amber-400">You should check</p>
              <p className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">{summary.needsAttention}</p>
              <p className="mt-1 text-xs">Open items needing a person</p>
            </button>
            <button
              type="button"
              onClick={() => {
                if (office) office.setWorkspace('cases');
                else window.location.assign('/dashboard/office?workspace=cases');
              }}
              className="min-h-11 touch-manipulation rounded-2xl border border-border bg-card p-3 text-left sm:p-5"
            >
              <p className="text-xs font-black uppercase text-muted-foreground">No staff owner yet</p>
              <p className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">{summary.unassigned}</p>
              <p className="mt-1 text-xs text-muted-foreground">Open Help Requests to assign</p>
            </button>
            <button
              type="button"
              onClick={() => office?.setWorkspace('settings', 'health')}
              className={`min-h-11 touch-manipulation rounded-2xl border p-3 text-left sm:p-5 ${
                summary.failedMessages ? 'border-rose-500/30 bg-rose-500/10' : 'border-emerald-500/30 bg-emerald-500/10'
              }`}
            >
              <p className="text-xs font-black uppercase">Messages that failed</p>
              <p className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">{summary.failedMessages}</p>
              <p className="mt-1 text-xs">Successful recently: {summary.successfulMessages}</p>
            </button>
            <button
              type="button"
              onClick={() => office?.setWorkspace('settings', 'health')}
              className={`min-h-11 touch-manipulation rounded-2xl border p-3 text-left sm:p-5 ${
                summary.automationProblems ? 'border-rose-500/30 bg-rose-500/10' : 'border-emerald-500/30 bg-emerald-500/10'
              }`}
            >
              <p className="text-xs font-black uppercase">Automatic work problems</p>
              <p className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">{summary.automationProblems}</p>
              <p className="mt-1 text-xs">Working normally: {summary.automationHealthy}</p>
            </button>
          </section>

          <nav className="flex flex-wrap gap-2" aria-label="Office desk views">
            {(
              [
                ['attention', 'Attention', '1. Work needing attention'],
                ['messages', 'Messages', '2. Messages and activity'],
                ['guide', 'Guide', '3. Simple daily guide'],
              ] as const
            ).map(([key, short, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setView(key)}
                className={`min-h-11 shrink-0 touch-manipulation rounded-xl px-3 py-2 text-sm font-black sm:px-4 ${
                  view === key ? 'bg-primary text-primary-foreground' : 'border border-border bg-card'
                }`}
              >
                <span className="sm:hidden">{short}</span>
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </nav>

          {view === 'attention' && data ? (
            <section className="overflow-hidden rounded-2xl border border-border bg-card">
              <div className="border-b border-border p-4 sm:p-5">
                <h2 className="text-lg font-black">Work needing a human</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Begin at the top. Help-request items open the full case. Failed deliveries without a case open Scheduled jobs.
                </p>
                <div className="-mx-1 mt-4 flex gap-2 overflow-x-auto px-1 scrollbar-hide sm:flex-wrap" role="group" aria-label="Attention queue filters">
                  {(
                    [
                      ['all', 'All'],
                      ['my_queue', 'My queue'],
                      ['unassigned', 'Unassigned'],
                      ['overdue', 'Overdue'],
                      ['failed_delivery', 'Failed delivery'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={attentionFilter === key}
                      onClick={() => setAttentionFilter(key)}
                      className={`min-h-11 shrink-0 touch-manipulation rounded-lg px-3 text-sm font-semibold ${
                        attentionFilter === key ? 'bg-primary text-primary-foreground' : 'border border-border bg-background'
                      }`}
                    >
                      {label}{' '}
                      <span className={`ml-1 rounded-full px-1.5 py-0.5 text-[11px] ${
                        attentionFilter === key ? 'bg-white/20 text-primary-foreground' : 'bg-muted text-muted-foreground'
                      }`}>
                        {attentionCounts[key]}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              {filteredAttention.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-xl font-black text-emerald-600 dark:text-emerald-400">All clear</p>
                  <p className="mt-2 text-sm text-muted-foreground">The automatic office can continue working. Check again later.</p>
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {filteredAttention.map((row) => (
                    <article key={row.id} className={`p-4 sm:p-5 ${row.restricted ? 'bg-rose-500/5' : ''}`}>
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap gap-2">
                            <span className="rounded-full bg-muted px-2 py-1 text-[11px] font-black">{row.reason}</span>
                            {row.restricted ? (
                              <span className="rounded-full bg-rose-500/10 px-2 py-1 text-[11px] font-black text-rose-600 dark:text-rose-400">
                                Private: approved staff only
                              </span>
                            ) : null}
                          </div>
                          <h3 className="mt-2 break-words text-lg font-black">{row.person}</h3>
                          <p className="break-words font-bold">Item: {row.item}</p>
                          <p className="mt-1 break-words text-sm text-muted-foreground">Staff owner: {row.owner}</p>
                          <p className="mt-2 break-words text-sm">
                            <span className="font-black">Do next:</span> {row.nextAction}
                          </p>
                          {row.dueAt ? (
                            <p className="mt-1 text-xs text-muted-foreground">Due: {new Date(row.dueAt).toLocaleString()}</p>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => openAttentionItem(row)}
                          className="min-h-11 w-full shrink-0 touch-manipulation rounded-xl bg-primary px-4 py-3 text-center text-sm font-black text-primary-foreground lg:w-auto"
                        >
                          {row.caseId ? 'Open this work' : row.openTarget === 'families' ? 'Answer them' : 'Open scheduled jobs'}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          ) : null}

          {view === 'messages' && data ? (
            <section className="overflow-hidden rounded-2xl border border-border bg-card">
              <div className="border-b border-border p-4 sm:p-5">
                <h2 className="text-lg font-black">Messages and office activity</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Search by a person&apos;s name or the real item. Related links open inside Office Center when possible.
                </p>
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search a name or item"
                  className="mt-4 min-h-11 w-full rounded-xl border border-border bg-background px-4 py-3 text-sm"
                />
              </div>
              {visibleActivity.length === 0 ? (
                <p className="p-10 text-center text-sm text-muted-foreground">No matching activity was found.</p>
              ) : (
                <div className="divide-y divide-border">
                  {visibleActivity.map((row) => (
                    <article key={row.id} className="p-4 sm:p-5">
                      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-black uppercase text-primary">{row.kind}</p>
                          <h3 className="mt-1 break-words font-black">{row.person}</h3>
                          <p className="break-words font-bold">{row.item}</p>
                          <p className="mt-1 break-words text-sm text-muted-foreground">{row.summary}</p>
                        </div>
                        <div className="shrink-0 text-left sm:text-right">
                          <p
                            className={`text-sm font-black ${
                              row.result.toLowerCase() === 'failed' ? 'text-rose-600 dark:text-rose-400' : row.result.toLowerCase() === 'suppressed' ? 'text-muted-foreground' : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {resultLabel(row.result)}
                          </p>
                          <p className="text-xs text-muted-foreground">{channelLabel(row.channel)}</p>
                          <p className="mt-1 text-xs text-muted-foreground">{new Date(row.createdAt).toLocaleString()}</p>
                        </div>
                      </div>
                      {row.link ? (
                        <button
                          type="button"
                          onClick={() => openRelated(row.link)}
                          className="mt-3 inline-block min-h-11 touch-manipulation py-2 text-sm font-black text-primary"
                        >
                          Open the related item
                        </button>
                      ) : null}
                    </article>
                  ))}
                </div>
              )}
            </section>
          ) : null}

          {view === 'guide' ? (
            <section className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-border bg-card p-6">
                <h2 className="text-lg font-black">Your five-minute morning check</h2>
                <ol className="mt-4 space-y-3 text-sm">
                  <li>
                    <b>1. Look at “You should check.”</b> If it is zero, no customer work is waiting.
                  </li>
                  <li>
                    <b>2. Assign work with no staff owner.</b> Tap the unassigned card — it opens Help Requests in this
                    same Office Center.
                  </li>
                  <li>
                    <b>3. Check failed messages.</b> The card opens Scheduled Work so you can retry without leaving.
                  </li>
                  <li>
                    <b>4. Check automatic work problems.</b> Green means leave it running.
                  </li>
                  <li>
                    <b>5. Review the daily activity.</b> Search a person&apos;s name when someone asks what happened.
                  </li>
                </ol>
              </div>
              <div className="rounded-2xl border border-border bg-card p-6">
                <h2 className="text-lg font-black">What the system does without you</h2>
                <ul className="mt-4 space-y-3 text-sm">
                  <li>It sends approved reminders and service messages.</li>
                  <li>It records what was sent and whether it arrived.</li>
                  <li>It groups replies into one customer history.</li>
                  <li>It assigns ordinary work to available staff on duty.</li>
                  <li>It puts away classes that stay empty for two weeks of term, and brings one back when a learner joins.</li>
                  <li>It corrects records that still point to a class&apos;s old programme.</li>
                  <li>It sends you a short morning note when it did something or something needs you.</li>
                  <li>It raises late, failed, private, or unusual work for a person.</li>
                  <li>It respects finance controls and marketing permission.</li>
                </ul>
                <div className="mt-5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => office?.setWorkspace('settings', 'health')}
                    className="min-h-11 touch-manipulation rounded-xl border border-border px-3 py-2 text-sm font-black"
                  >
                    Scheduled Work
                  </button>
                  <button
                    type="button"
                    onClick={() => office?.setWorkspace('settings', 'automation')}
                    className="min-h-11 touch-manipulation rounded-xl border border-border px-3 py-2 text-sm font-black"
                  >
                    Automatic Work Settings
                  </button>
                  <button
                    type="button"
                    onClick={() => office?.setWorkspace('duty')}
                    className="min-h-11 touch-manipulation rounded-xl border border-border px-3 py-2 text-sm font-black"
                  >
                    Staff on Duty
                  </button>
                  <Link
                    href="/dashboard/academic#academic-exceptions"
                    className="min-h-11 touch-manipulation rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm font-black text-amber-800 dark:text-amber-300"
                  >
                    Academic exceptions
                  </Link>
                  <Link
                    href="/dashboard/accountability"
                    className="min-h-11 touch-manipulation rounded-xl border border-border px-3 py-2 text-sm font-black"
                  >
                    Accountability census
                  </Link>
                  <Link
                    href="/dashboard/finance"
                    className="min-h-11 touch-manipulation rounded-xl border border-border px-3 py-2 text-sm font-black"
                  >
                    Finance Center
                  </Link>
                </div>
              </div>
            </section>
          ) : null}
          <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">Other offices</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  href="/dashboard/academic#academic-exceptions"
                  className="inline-flex min-h-11 items-center touch-manipulation rounded-xl bg-amber-500/15 px-3.5 py-2 text-xs font-black text-amber-800 dark:text-amber-300"
                >
                  Exceptions
                </Link>
                <Link
                  href="/dashboard/accountability"
                  className="inline-flex min-h-11 items-center touch-manipulation rounded-xl border border-border px-3.5 py-2 text-xs font-black hover:border-primary/50"
                >
                  Accountability
                </Link>
                <Link
                  href="/dashboard/partnerships"
                  className="inline-flex min-h-11 items-center touch-manipulation rounded-xl border border-border px-3.5 py-2 text-xs font-black hover:border-primary/50"
                >
                  Partnerships
                </Link>
                <Link
                  href="/dashboard/classes"
                  className="inline-flex min-h-11 items-center touch-manipulation rounded-xl border border-border px-3.5 py-2 text-xs font-black hover:border-primary/50"
                >
                  Classes
                </Link>
                <Link
                  href="/dashboard/finance"
                  className="inline-flex min-h-11 items-center touch-manipulation rounded-xl border border-border px-3.5 py-2 text-xs font-black hover:border-primary/50"
                >
                  Finance
                </Link>
              </div>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
