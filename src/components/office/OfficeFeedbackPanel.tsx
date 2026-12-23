'use client';

import { useMemo, useState } from 'react';
import { useOfficeOptional, useOfficeReload } from './OfficeContext';
import { OfficeFeedbackDetailPanel } from './OfficeFeedbackDetailPanel';

interface FeedbackRow {
  id: string;
  user_name: string;
  type: string;
  rating: number | null;
  subject: string;
  message: string;
  status: string;
  created_at: string;
}

const STATUS_NAMES: Record<string, string> = {
  active: 'To answer', new: 'New', reopened: 'Needs help again', in_progress: 'Being handled', resolved: 'Solved', closed: 'Closed', all: 'All',
};
const TYPE_NAMES: Record<string, string> = { complaint: 'Complaint', suggestion: 'Suggestion', praise: 'Praise', bug: 'Problem with the app', question: 'Question', general: 'General' };
const inStatus = (row: FeedbackRow, status: string) =>
  status === 'all' || (status === 'active' ? ['new', 'reopened', 'in_progress'].includes(row.status) : row.status === status);

type Props = { embedded?: boolean; mode?: 'admin' | 'teacher' };

export function OfficeFeedbackPanel({ embedded = false, mode = 'admin' }: Props) {
  const office = useOfficeOptional();
  const feedbackId = office?.feedbackId ?? null;
  const isTeacherQueue = mode === 'teacher';
  const [rows, setRows] = useState<FeedbackRow[]>([]);
  const [status, setStatus] = useState('active');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setError('');
    try {
      const res = await fetch('/api/feedback', { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to load feedback.');
      setRows(json.data || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load feedback.');
    } finally {
      setLoading(false);
    }
  };
  useOfficeReload(['feedback', 'cases', 'duty', 'desk'], load);

  const visible = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter((row) => inStatus(row, status)
      && words.every((word) => `${row.subject} ${row.message} ${row.user_name}`.toLowerCase().includes(word)));
  }, [rows, status, search]);

  if (feedbackId) {
    return <OfficeFeedbackDetailPanel feedbackId={feedbackId} />;
  }

  return (
    <div className={embedded ? 'space-y-4' : 'mx-auto max-w-6xl space-y-6 p-4 md:p-8'}>
      {!embedded ? (
        <div>
          <p className="text-xs font-black uppercase tracking-[0.25em] text-primary">
            {isTeacherQueue ? 'Current duty' : 'Customer care'}
          </p>
          <h1 className="mt-2 text-3xl font-black text-foreground">
            {isTeacherQueue ? 'My assigned service work' : 'Feedback work queue'}
          </h1>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          Your answer goes to the person and is kept with their help request.
        </p>
      )}

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-hide">
        {['active', 'new', 'reopened', 'in_progress', 'resolved', 'closed', 'all'].map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setStatus(value)}
            className={`min-h-11 shrink-0 touch-manipulation rounded-full px-4 py-2 text-sm font-semibold ${
              status === value ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
            }`}
          >
            {STATUS_NAMES[value]} <span className="tabular-nums">{rows.filter((row) => inStatus(row, value)).length}</span>
          </button>
        ))}
      </div>

      <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search feedback" placeholder="Search a name or subject"
        className="min-h-11 w-full rounded-xl border border-border bg-background px-4 text-base sm:text-sm" />

      {loading ? <p className="text-sm text-muted-foreground">Loading feedback...</p> : null}
      {error ? <p className="rounded-xl bg-red-500/10 p-4 text-sm text-red-600 dark:text-red-400">{error}</p> : null}
      {!loading && !error && visible.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
          {search ? 'No feedback matches that search.' : 'No feedback here.'}
        </p>
      ) : null}

      <div className="space-y-3">
        {visible.map((row) => (
          <button
            key={row.id}
            type="button"
            onClick={() => {
              if (office) office.openFeedback(row.id);
              else window.location.assign(`/dashboard/feedback/${row.id}`);
            }}
            className="block w-full touch-manipulation rounded-2xl border border-border bg-card p-4 text-left sm:p-5 shadow-sm active:border-primary/50"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap gap-2 text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                  <span>{TYPE_NAMES[row.type] ?? row.type}</span>
                  {row.rating ? <span>{row.rating}/5</span> : null}
                </div>
                <h2 className="mt-2 font-black text-foreground">{row.subject}</h2>
                <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{row.message}</p>
                <p className="mt-3 text-xs text-muted-foreground">
                  {row.user_name} · {new Date(row.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
                </p>
              </div>
              <span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground">
                {STATUS_NAMES[row.status] ?? row.status}
              </span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
