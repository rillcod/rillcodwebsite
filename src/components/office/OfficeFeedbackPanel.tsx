'use client';

import { useMemo, useState } from 'react';
import { FeedbackThread, type FeedbackRow } from '@/components/feedback/FeedbackThread';
import { PLAIN_BUTTON } from '@/components/people/PeopleList';
import { isOpen, KIND_WORDS, STATE_FOR_OFFICE } from '@/lib/feedback/words';
import { useOfficeOptional, useOfficeReload } from './OfficeContext';

const TABS = ['active', 'resolved', 'closed', 'all'] as const;
const inTab = (row: FeedbackRow, tab: string) => tab === 'all' || (tab === 'active' ? isOpen(row.status) : row.status === tab);

/** What people told us, waiting for an answer. The office sees all; a teacher on duty sees their own. */
export function OfficeFeedbackPanel({ embedded = false }: { embedded?: boolean }) {
  const office = useOfficeOptional();
  const [here, setHere] = useState<string | null>(null);
  const openId = office?.feedbackId ?? here;
  const [rows, setRows] = useState<FeedbackRow[]>([]);
  const [tab, setTab] = useState<(typeof TABS)[number]>('active');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState('');

  const load = async () => {
    setProblem('');
    try {
      const res = await fetch('/api/feedback', { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'The messages did not load. Please try again.');
      setRows(json.data || []);
    } catch (cause) { setProblem(cause instanceof Error ? cause.message : 'The messages did not load. Please try again.'); } finally { setLoading(false); }
  };
  useOfficeReload(['feedback', 'cases', 'duty', 'desk'], load);

  const visible = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    // The one that has waited longest is first while it still needs an answer.
    return rows
      .filter((row) =>
        inTab(row, tab)
        && (typeFilter === 'all' || row.type === typeFilter)
        && words.every((word) => `${row.subject} ${row.message} ${row.user_name}`.toLowerCase().includes(word)),
      )
      .sort((a, b) => (tab === 'active' ? 1 : -1) * (Date.parse(a.created_at) - Date.parse(b.created_at)));
  }, [rows, tab, typeFilter, search]);

  const waitedDays = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000));
  const waited = (iso: string) => {
    const days = waitedDays(iso);
    return days < 1 ? 'today' : days === 1 ? 'since yesterday' : `${days} days`;
  };

  if (openId) return <div className={embedded ? '' : 'mx-auto max-w-2xl p-4'}><FeedbackThread key={openId} id={openId} onBack={() => { if (office) office.clearFeedback(); setHere(null); void load(); }} onChanged={() => { if (office) office.notifyOfficeChange('feedback'); else void load(); }} onOpenCase={office ? (id) => office.openCase(id) : undefined} /></div>;

  return (
    <div className={embedded ? 'space-y-3' : 'mx-auto max-w-3xl space-y-3 p-4'}>
      {!embedded && (
        <div>
          <h1 className="text-xl font-black text-foreground">Help, Questions &amp; Feedback</h1>
          <p className="text-sm text-muted-foreground">Oldest unanswered requests stay at the top so nothing slips through.</p>
        </div>
      )}
      <div className="space-y-2 rounded-2xl border border-border bg-card p-3">
        <div role="group" aria-label="Which messages" className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap sm:gap-2">
          {TABS.map((key) => (
            <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}
              className={`min-h-10 rounded-xl border px-3 text-xs sm:text-sm font-bold transition-colors ${tab === key ? 'border-primary bg-primary text-primary-foreground shadow-sm' : 'border-border bg-background text-foreground hover:bg-muted'}`}>
              {STATE_FOR_OFFICE[key]} <span className="tabular-nums opacity-80">{rows.filter((row) => inTab(row, key)).length}</span>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Search messages"
            placeholder="Search by name, subject, or message…"
            className="min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary sm:col-span-8"
          />
          <select
            aria-label="Filter by topic"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-semibold text-foreground sm:col-span-4"
          >
            <option value="all">All topics</option>
            {Object.entries(KIND_WORDS).map(([k, label]) => (
              <option key={k} value={k}>{label}</option>
            ))}
          </select>
        </div>
      </div>

      {problem ? <div role="alert" className="flex flex-wrap items-center gap-2 rounded-2xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{problem}<button type="button" className={PLAIN_BUTTON} onClick={() => void load()}>Try again</button></div>
        : loading ? <p className="py-8 text-center text-sm text-muted-foreground">Loading messages…</p>
          : visible.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-muted-foreground">{search || typeFilter !== 'all' ? 'Nothing matches those filters.' : tab === 'active' ? 'All caught up — everybody has an answer.' : 'Nothing here yet.'}</p>
              {(search || typeFilter !== 'all') && (
                <button type="button" onClick={() => { setSearch(''); setTypeFilter('all'); }} className="text-xs font-bold text-primary hover:underline">Clear filters</button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              {visible.map((row) => {
                const open = isOpen(row.status);
                const overdue = open && waitedDays(row.created_at) >= 2;
                return (
                  <li key={row.id}>
                    <button type="button" onClick={() => (office ? office.openFeedback(row.id) : setHere(row.id))} className="w-full px-4 py-3.5 text-left text-sm text-foreground hover:bg-muted/50 transition-colors">
                      <span className="flex items-start justify-between gap-2">
                        <span className="min-w-0">
                          <span className="block break-words font-bold text-foreground">{row.subject || row.user_name}</span>
                          <span className="block text-xs text-muted-foreground">{row.user_name}</span>
                        </span>
                        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold ${row.type === 'complaint' && open ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'border-border bg-muted text-muted-foreground'}`}>
                          {KIND_WORDS[row.type] ?? row.type}
                        </span>
                      </span>
                      <span className="mt-1.5 line-clamp-2 break-words text-sm text-foreground/90">{row.message}</span>
                      <span className={`mt-1.5 inline-block text-xs font-semibold ${overdue ? 'text-amber-800 dark:text-amber-300' : 'text-muted-foreground'}`}>
                        {open ? `Waiting ${waited(row.created_at)}` : STATE_FOR_OFFICE[row.status]}
                        {row.satisfaction_score ? (row.satisfaction_score >= 4 ? ' · Rated helpful' : ' · Needs follow-up') : ''}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
    </div>
  );
}
