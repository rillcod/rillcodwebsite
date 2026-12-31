'use client';

import { useMemo, useState } from 'react';
import { newsletterPlainText } from '@/lib/newsletter-markdown';
import { FIELD, PLAIN, PRIMARY, PURPOSE_LABELS, STATUS_LABELS, articleLink, articlePostLink, newsLink, showDate, statusOf, type Newsletter, type StatusFilter } from './types';

const BADGE: Record<Exclude<StatusFilter, 'all'>, string> = {
  draft: 'bg-amber-500/15 text-amber-900 dark:text-amber-200',
  scheduled: 'bg-sky-500/15 text-sky-900 dark:text-sky-200',
  published: 'bg-emerald-500/15 text-emerald-900 dark:text-emerald-200',
};

export function NewsletterList({ items, loading, problem, canWrite, isAdmin, busyId, onOpen, onNew, onCopy, onDelete, onUnschedule, onRetry }: {
  items: Newsletter[];
  loading: boolean;
  problem: string | null;
  canWrite: boolean;
  isAdmin: boolean;
  busyId: string | null;
  onOpen: (item: Newsletter) => void;
  onNew: () => void;
  onCopy: (item: Newsletter) => void;
  onDelete: (item: Newsletter) => void;
  onUnschedule: (item: Newsletter) => void;
  onRetry: () => void;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');

  const counts = useMemo(() => {
    const result: Record<StatusFilter, number> = { all: items.length, draft: 0, scheduled: 0, published: 0 };
    for (const item of items) result[statusOf(item)] += 1;
    return result;
  }, [items]);

  const shown = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter((item) => (filter === 'all' || statusOf(item) === filter)
      && words.every((word) => `${item.title} ${item.content}`.toLowerCase().includes(word)));
  }, [items, search, filter]);

  if (loading) {
    return (
      <div className="space-y-3" role="status" aria-label="Loading newsletters">
        {[0, 1, 2].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl border border-border bg-card" />)}
      </div>
    );
  }
  if (problem) {
    return (
      <div role="alert" className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-5 text-sm text-rose-900 dark:text-rose-100">
        <p className="font-semibold">{problem}</p>
        <button type="button" onClick={onRetry} className={`${PLAIN} mt-3`}>Try again</button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row">
        {(items.length > 3 || search) && (
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search newsletters" placeholder="Search newsletters" className={`${FIELD} sm:flex-1`} />
        )}
        {canWrite && <button type="button" onClick={onNew} className={`${PRIMARY} sm:ml-auto`}>New newsletter</button>}
      </div>

      {canWrite && items.length > 0 && (
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-muted p-1 sm:inline-grid" role="group" aria-label="Show">
          {(Object.keys(STATUS_LABELS) as StatusFilter[]).map((key) => (
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
              className={`min-h-10 touch-manipulation rounded-lg px-2 text-[13px] font-semibold sm:px-4 ${filter === key ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'}`}>
              {STATUS_LABELS[key]} <span className="tabular-nums">{counts[key]}</span>
            </button>
          ))}
        </div>
      )}

      {shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-5 py-12 text-center">
          <p className="font-semibold text-foreground">
            {items.length === 0 ? (canWrite ? 'No newsletters yet' : 'No newsletters for you yet') : 'Nothing matches'}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {items.length === 0
              ? (canWrite ? 'Start from a ready layout, or write your own.' : 'School news will show here when it is sent.')
              : 'Try another word, or show all.'}
          </p>
        </div>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {shown.map((item) => {
            const status = statusOf(item);
            const editable = canWrite && item._can_edit !== false;
            return (
              <li key={item.id} className="flex min-w-0 flex-col rounded-2xl border border-border bg-card">
                <button type="button" onClick={() => onOpen(item)} className="min-w-0 flex-1 touch-manipulation rounded-2xl p-4 text-left hover:bg-muted/40">
                  <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {editable && <span className={`rounded-full px-2 py-0.5 font-semibold ${BADGE[status]}`}>{status === 'draft' ? 'Draft' : STATUS_LABELS[status]}</span>}
                    {editable && articleLink(item) && <span className="rounded-full bg-primary/15 px-2 py-0.5 font-semibold text-foreground">On the website</span>}
                    {item._unread && <span className="rounded-full bg-primary px-2 py-0.5 font-semibold text-primary-foreground">New</span>}
                    <span>{status === 'scheduled' ? `Goes out ${showDate(item.scheduled_for, true)}` : showDate(status === 'published' ? item.published_at ?? item.created_at : item.created_at)}</span>
                    {editable && item.purpose && item.purpose !== 'service' && <span>{PURPOSE_LABELS[item.purpose]}</span>}
                  </span>
                  <span className="mt-2 line-clamp-2 block break-words text-base font-bold text-foreground">{item.title}</span>
                  <span className="mt-1 line-clamp-2 block break-words text-sm leading-6 text-muted-foreground">{newsletterPlainText(item.content).replace(/\s+/g, ' ').slice(0, 180)}</span>
                  {editable && status === 'published' && !!item._total && (
                    <span className="mt-2 block text-sm text-foreground">Opened by {item._viewed ?? 0} of {item._total} people</span>
                  )}
                </button>
                {editable && (
                  <div className="flex border-t border-border text-sm font-semibold">
                    {status === 'scheduled' && (
                      <button type="button" disabled={busyId === item.id} onClick={() => onUnschedule(item)} className="min-h-11 flex-1 touch-manipulation px-2 text-foreground hover:bg-muted disabled:opacity-50">Stop sending</button>
                    )}
                    {isAdmin && articleLink(item) && <a href={articlePostLink(item.id)} className="inline-flex min-h-11 flex-1 touch-manipulation items-center justify-center px-2 text-primary hover:bg-muted">Make a post</a>}
                    {newsLink(item) && <a href={newsLink(item)!} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 flex-1 touch-manipulation items-center justify-center px-2 text-primary hover:bg-muted">WhatsApp</a>}
                    <button type="button" disabled={busyId === item.id} onClick={() => onCopy(item)} className="min-h-11 flex-1 touch-manipulation px-2 text-foreground hover:bg-muted disabled:opacity-50">Use again</button>
                    <button type="button" disabled={busyId === item.id} onClick={() => onDelete(item)} className="min-h-11 flex-1 touch-manipulation px-2 text-rose-700 hover:bg-rose-500/10 disabled:opacity-50 dark:text-rose-300">Delete</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
