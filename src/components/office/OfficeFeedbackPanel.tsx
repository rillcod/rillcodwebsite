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
    return rows.filter((row) => inTab(row, tab) && words.every((word) => `${row.subject} ${row.message} ${row.user_name}`.toLowerCase().includes(word)))
      .sort((a, b) => (tab === 'active' ? 1 : -1) * (Date.parse(a.created_at) - Date.parse(b.created_at)));
  }, [rows, tab, search]);
  const waited = (iso: string) => { const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000); return days < 1 ? 'today' : days === 1 ? 'since yesterday' : `${days} days`; };

  if (openId) return <div className={embedded ? '' : 'mx-auto max-w-2xl p-4'}><FeedbackThread key={openId} id={openId} onBack={() => { if (office) office.clearFeedback(); setHere(null); void load(); }} onChanged={() => { if (office) office.notifyOfficeChange('feedback'); else void load(); }} onOpenCase={office ? (id) => office.openCase(id) : undefined} /></div>;

  return (
    <div className={embedded ? 'space-y-3' : 'mx-auto max-w-3xl space-y-3 p-4'}>
      {!embedded && <h1 className="text-xl font-bold text-foreground">Help and feedback</h1>}
      <div role="group" aria-label="Which messages" className="flex flex-wrap gap-2">
        {TABS.map((key) => (
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}
            className={`min-h-11 rounded-xl border px-4 text-sm font-semibold ${tab === key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted'}`}>
            {STATE_FOR_OFFICE[key]} {rows.filter((row) => inTab(row, key)).length}
          </button>
        ))}
      </div>
      {rows.length > 8 && <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search messages" placeholder="Search a name or a word" className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground outline-none focus:border-primary" />}
      {problem ? <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">{problem}<button type="button" className={PLAIN_BUTTON} onClick={() => void load()}>Try again</button></div>
        : loading ? <p className="text-sm text-muted-foreground">Loading…</p>
          : visible.length === 0 ? <p className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">{search ? 'Nothing matches those words.' : tab === 'active' ? 'Everybody has an answer.' : 'Nothing here.'}</p> : (
            <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
              {visible.map((row) => (
                <li key={row.id}>
                  <button type="button" onClick={() => (office ? office.openFeedback(row.id) : setHere(row.id))} className="w-full px-4 py-3 text-left text-sm text-foreground hover:bg-muted">
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0 break-words font-semibold">{row.user_name}</span>
                      <span className={`shrink-0 font-semibold ${row.type === 'complaint' && isOpen(row.status) ? 'text-destructive' : 'text-muted-foreground'}`}>{KIND_WORDS[row.type] ?? row.type}</span>
                    </span>
                    <span className="mt-1 line-clamp-2 break-words">{row.message}</span>
                    <span className="mt-1 block text-muted-foreground">{isOpen(row.status) ? `Waiting ${waited(row.created_at)}` : STATE_FOR_OFFICE[row.status]}{row.satisfaction_score ? (row.satisfaction_score >= 4 ? '. It helped' : '. It did not help') : ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
    </div>
  );
}
