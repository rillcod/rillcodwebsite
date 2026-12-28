'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Modal from '@/components/ui/Modal';
import { matchesStudentQuery } from '@/lib/students/smart-name-match';
import { filterSavedRecords, recordSessions, sessionLabel, type RecordFilter, type SavedRecord } from '@/lib/reports/saved-records';

const FIELD = 'min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none';
const PAGE = 40;

/** Every saved report you may open, in any term. Search by name, class, course or term. */
export function SavedReportFinder({ onOpen, onClose, learners = [], onOpenLearner }: {
  onOpen: (record: SavedRecord) => void; onClose: () => void;
  /** Learners who can be opened even with no report yet. */
  learners?: Array<{ id: string; full_name: string | null; grade?: string | null; section_class?: string | null }>;
  onOpenLearner?: (id: string) => void;
}) {
  const [records, setRecords] = useState<SavedRecord[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<RecordFilter>({ query: '', session: '', status: 'all', className: '' });
  const [shown, setShown] = useState(PAGE);
  const set = (patch: Partial<RecordFilter>) => { setFilter((f) => ({ ...f, ...patch })); setShown(PAGE); };

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await fetch('/api/reports/records', { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Your saved reports could not be loaded.');
      setRecords(json.records ?? []);
    } catch (e) { setError(e instanceof Error ? e.message : 'Your saved reports could not be loaded.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const sessions = useMemo(() => recordSessions(records ?? []), [records]);
  const classNames = useMemo(() => [...new Set(filterSavedRecords(records ?? [], { ...filter, query: '', className: '', status: 'all' })
    .map((r) => r.section_class).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [records, filter]);
  const found = useMemo(() => filterSavedRecords(records ?? [], filter), [records, filter]);
  const people = useMemo(() => (onOpenLearner && filter.query.trim().length >= 2 ? learners.filter((l) => matchesStudentQuery(l, filter.query)).slice(0, 8) : []), [learners, onOpenLearner, filter.query]);
  const filtered = Boolean(filter.query || filter.session || filter.className || filter.status !== 'all');

  return (
    <Modal isOpen onClose={onClose} size="xl" title="Find a saved report">
      <div className="space-y-4">
        <input type="search" autoFocus aria-label="Search saved reports" className={FIELD} value={filter.query}
          placeholder="Name, class, course or term. Example: ada third term" onChange={(e) => set({ query: e.target.value })} />
        <div className="grid gap-2 sm:grid-cols-3">
          <select aria-label="Term" className={FIELD} value={filter.session} onChange={(e) => set({ session: e.target.value, className: '' })}>
            <option value="">All terms</option>{sessions.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select aria-label="Class" className={FIELD} value={filter.className} onChange={(e) => set({ className: e.target.value })}>
            <option value="">All classes</option>{classNames.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select aria-label="Status" className={FIELD} value={filter.status} onChange={(e) => set({ status: e.target.value as RecordFilter['status'] })}>
            <option value="all">Drafts and published</option><option value="draft">Drafts</option><option value="published">Published</option>
          </select>
        </div>

        {error ? (
          <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error} <button type="button" className="font-bold text-primary" onClick={() => void load()}>Try again</button></p>
        ) : !records ? <p className="py-8 text-center text-sm text-muted-foreground">Loading saved reports…</p> : (
          <>
            <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
              <p aria-live="polite">{found.length} report{found.length === 1 ? '' : 's'}</p>
              {filtered && <button type="button" className="min-h-10 font-bold text-primary" onClick={() => set({ query: '', session: '', status: 'all', className: '' })}>Clear</button>}
            </div>
            {!found.length && <p className="py-6 text-center text-sm text-muted-foreground">{filtered ? 'No saved report matches. Try fewer words or another term.' : 'No saved reports yet.'}</p>}
            <ul className="divide-y divide-border rounded-lg border border-border empty:hidden">
              {found.slice(0, shown).map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => onOpen(r)} className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-foreground">{r.current_name || r.student_name || 'Student'}</span>
                      <span className="block truncate text-xs text-muted-foreground">{[sessionLabel(r), r.section_class, r.course_name].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className={`shrink-0 text-xs font-bold ${r.is_published ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`}>
                      {r.is_published ? 'Published' : 'Draft'}{r.overall_score != null ? ` · ${Math.round(Number(r.overall_score))}%` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {found.length > shown && <button type="button" className="min-h-11 w-full rounded-lg border border-border text-sm font-bold text-foreground" onClick={() => setShown((n) => n + PAGE)}>Show more ({found.length - shown} left)</button>}
            {people.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-bold text-foreground">Or write a report for</p>
                <div className="flex flex-wrap gap-2">
                  {people.map((l) => (
                    <button key={l.id} type="button" onClick={() => onOpenLearner?.(l.id)} className="min-h-11 rounded-lg border border-border px-3 text-left text-sm font-semibold text-foreground hover:border-primary/50">
                      {l.full_name} <span className="font-normal text-muted-foreground">{l.section_class || l.grade || ''}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
