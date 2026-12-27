'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import {
  ArrowPathIcon,
  CheckCircleIcon,
  ClockIcon,
  CloudArrowUpIcon,
  ExclamationTriangleIcon,
  LockClosedIcon,
  XMarkIcon,
} from '@/lib/icons';
import { FinanceModalPortal } from '@/components/finance/FinanceModalPortal';
import {
  describeWorkspaceKey,
  flushFinanceWorkspace,
  getFinanceSyncStatus,
  hydrateFinanceWorkspace,
  listFinanceWorkspaceRecords,
  onFinanceRecordsReplaced,
  subscribeFinanceSync,
  type FinanceSyncStatus,
  type WorkspaceRecordSummary,
} from '@/lib/finance/workspace-sync';

const SERVER_STATUS: FinanceSyncStatus = { state: 'idle', pending: 0, lastSavedAt: null, message: null, schoolId: null };

function fmtTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return sameDay ? `today ${time}` : `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()} ${time}`;
}

const naira = (n: number) => `₦${(Number(n) || 0).toLocaleString('en-NG')}`;

interface Props {
  schoolId: string;
  schoolName?: string;
  /** Called after the database copy replaced something on this device, so editors reload. */
  onRecordsChanged?: () => void;
}

/**
 * Shows, in plain words, whether the finance records are saved to the database,
 * and opens "Saved records & history" (who changed what, when, and restore).
 */
export function FinanceWorkspaceSyncBar({ schoolId, schoolName, onRecordsChanged }: Props) {
  const status = useSyncExternalStore(subscribeFinanceSync, getFinanceSyncStatus, () => SERVER_STATUS);
  const [historyOpen, setHistoryOpen] = useState(false);

  // Pull the latest from the database whenever the school changes, and when the
  // person comes back to this tab after a while (another admin may have edited).
  useEffect(() => {
    if (!schoolId) return;
    let lastPull = 0;
    const pull = () => {
      lastPull = Date.now();
      return hydrateFinanceWorkspace(schoolId);
    };
    void pull();
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastPull > 60_000) void pull();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [schoolId]);

  const onRecordsChangedRef = useRef(onRecordsChanged);
  useEffect(() => { onRecordsChangedRef.current = onRecordsChanged; }, [onRecordsChanged]);
  useEffect(() => onFinanceRecordsReplaced(() => onRecordsChangedRef.current?.()), []);

  if (!schoolId) return null;

  const view = (() => {
    switch (status.state) {
      case 'idle':
      case 'loading':
        return { tone: 'border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-200', Icon: ArrowPathIcon, spin: true, text: 'Loading the latest records…' };
      case 'saving':
        return { tone: 'border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-200', Icon: CloudArrowUpIcon, spin: false, text: 'Saving…' };
      case 'offline':
        return { tone: 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200', Icon: ExclamationTriangleIcon, spin: false, text: status.message || 'Not saved yet — will retry automatically.' };
      case 'readonly':
        return { tone: 'border-border bg-muted/40 text-muted-foreground', Icon: LockClosedIcon, spin: false, text: status.message || 'View only.' };
      default:
        return {
          tone: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200',
          Icon: CheckCircleIcon,
          spin: false,
          text: status.lastSavedAt ? `All changes saved · ${fmtTime(status.lastSavedAt)}` : 'All changes saved',
        };
    }
  })();

  return (
    <>
      <div className={`flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 ${view.tone}`} role="status" aria-live="polite">
        <view.Icon className={`w-4 h-4 shrink-0 ${view.spin ? 'animate-spin' : ''}`} />
        <p className="text-xs font-semibold flex-1 min-w-[12rem]">
          {view.text}
          {status.pending > 0 && status.state !== 'saving' ? ` (${status.pending} waiting)` : ''}
        </p>
        {status.state === 'offline' && (
          <button
            type="button"
            onClick={() => void flushFinanceWorkspace()}
            className="min-h-9 px-3 rounded-lg border border-current/30 text-[11px] font-black uppercase tracking-wider hover:bg-white/30 dark:hover:bg-black/20"
          >
            Try again
          </button>
        )}
        <button
          type="button"
          onClick={() => setHistoryOpen(true)}
          className="min-h-9 px-3 rounded-lg border border-border bg-card text-foreground text-[11px] font-black uppercase tracking-wider hover:border-primary inline-flex items-center gap-1.5"
        >
          <ClockIcon className="w-3.5 h-3.5" /> Saved records &amp; history
        </button>
      </div>
      {historyOpen && (
        <WorkspaceHistoryModal
          schoolId={schoolId}
          schoolName={schoolName}
          onClose={() => setHistoryOpen(false)}
          onRestored={() => hydrateFinanceWorkspace(schoolId)}
        />
      )}
    </>
  );
}

interface Revision {
  revision: number;
  action: string;
  rowCount: number;
  totalAmount: number;
  changedAt: string;
  changedByName: string | null;
}

const ACTION_WORDS: Record<string, string> = {
  create: 'Created',
  update: 'Edited',
  delete: 'Deleted',
  restore: 'Brought back',
};

function WorkspaceHistoryModal({
  schoolId,
  schoolName,
  onClose,
  onRestored,
}: {
  schoolId: string;
  schoolName?: string;
  onClose: () => void;
  onRestored: () => Promise<void>;
}) {
  const [records, setRecords] = useState<WorkspaceRecordSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [revisions, setRevisions] = useState<Revision[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      await flushFinanceWorkspace();
      setRecords(await listFinanceWorkspaceRecords(schoolId));
    } catch (e: any) {
      setError(e?.message || 'Could not load saved records');
    }
  }, [schoolId]);

  useEffect(() => { void load(); }, [load]);

  const openRecord = useCallback(async (key: string) => {
    setSelected(key);
    setRevisions(null);
    try {
      const res = await fetch(`/api/finance/workspace/history?key=${encodeURIComponent(key)}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Could not load history');
      setRevisions(json?.data?.revisions ?? []);
    } catch (e: any) {
      toast.error(e?.message || 'Could not load history');
      setRevisions([]);
    }
  }, []);

  const restore = async (key: string, rev: Revision) => {
    const label = describeWorkspaceKey(key);
    if (!window.confirm(`Bring back ${label} as it was on ${fmtTime(rev.changedAt)}${rev.rowCount ? ` (${rev.rowCount} rows)` : ''}?\n\nThe current version stays in the history, so you can undo this.`)) return;
    setBusy(true);
    try {
      const res = await fetch('/api/finance/workspace/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, revision: rev.revision }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Could not restore');
      await onRestored();
      toast.success(`${label} restored.`);
      await load();
      await openRecord(key);
    } catch (e: any) {
      toast.error(e?.message || 'Could not restore');
    } finally {
      setBusy(false);
    }
  };

  const grouped = useMemo(() => {
    const list = (records ?? []).filter((r) => showDeleted || !r.deleted);
    const groups = new Map<string, WorkspaceRecordSummary[]>();
    for (const r of list) {
      const g = r.academicYear ? `${r.academicYear}/${Number(r.academicYear) + 1} session` : 'Settings for this school';
      const arr = groups.get(g);
      if (arr) arr.push(r);
      else groups.set(g, [r]);
    }
    return Array.from(groups.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([g, rs]) => [g, rs.sort((a, b) => (a.termNumber || '').localeCompare(b.termNumber || '') || a.label.localeCompare(b.label))] as const);
  }, [records, showDeleted]);

  const deletedCount = (records ?? []).filter((r) => r.deleted).length;

  return (
    <FinanceModalPortal onEscape={onClose}>
      <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4" onClick={onClose}>
        <div
          className="w-full sm:max-w-2xl max-h-[92dvh] overflow-hidden flex flex-col rounded-t-2xl sm:rounded-2xl border border-border bg-card shadow-2xl"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-label="Saved records and history"
        >
          <div className="flex items-start gap-3 border-b border-border px-4 py-3">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-black text-foreground">Saved records &amp; history</p>
              <p className="text-xs text-muted-foreground">
                {schoolName ? `${schoolName} · ` : ''}Everything here is stored in the database. Pick a record to see who changed it and to bring back an earlier version.
              </p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="min-h-9 min-w-9 rounded-lg border border-border hover:bg-muted grid place-items-center">
              <XMarkIcon className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
            {!records && !error && <p className="text-xs text-muted-foreground">Loading…</p>}
            {records && records.length === 0 && (
              <p className="text-xs text-muted-foreground border border-dashed border-border rounded-xl p-4 text-center">
                Nothing saved for this school yet. Registers and settlement figures appear here as soon as you enter them.
              </p>
            )}

            {grouped.map(([group, rs]) => (
              <div key={group} className="space-y-1.5">
                <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">{group}</p>
                {rs.map((r) => {
                  const isOpen = selected === r.key;
                  return (
                    <div key={r.key} className={`rounded-xl border ${isOpen ? 'border-primary' : 'border-border'} bg-background`}>
                      <button
                        type="button"
                        onClick={() => (isOpen ? setSelected(null) : void openRecord(r.key))}
                        className="w-full text-left px-3 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1"
                      >
                        <span className="text-xs font-bold text-foreground flex-1 min-w-[10rem]">
                          {r.label}
                          {r.deleted && <span className="ml-2 text-[10px] font-black uppercase text-rose-600 dark:text-rose-400">Deleted</span>}
                        </span>
                        {(r.kind === 'sbs_register' || r.kind === 'sbs_register_legacy') && (
                          <span className="text-[11px] text-muted-foreground">{r.rowCount} students · {naira(r.totalAmount)}</span>
                        )}
                        <span className="text-[11px] text-muted-foreground">
                          Last change {fmtTime(r.updatedAt)}{r.updatedByName ? ` by ${r.updatedByName}` : ''}
                        </span>
                      </button>
                      {isOpen && (
                        <div className="border-t border-border px-3 py-2 space-y-1.5">
                          {!revisions && <p className="text-[11px] text-muted-foreground">Loading history…</p>}
                          {revisions && revisions.length === 0 && <p className="text-[11px] text-muted-foreground">No earlier versions.</p>}
                          {revisions?.map((v, i) => (
                            <div key={v.revision} className="flex flex-wrap items-center gap-2 text-[11px]">
                              <span className="font-bold text-foreground w-24">{ACTION_WORDS[v.action] ?? v.action}</span>
                              <span className="text-muted-foreground flex-1 min-w-[10rem]">
                                {fmtTime(v.changedAt)}{v.changedByName ? ` · ${v.changedByName}` : ''}
                                {(r.kind === 'sbs_register' || r.kind === 'sbs_register_legacy') ? ` · ${v.rowCount} students · ${naira(v.totalAmount)}` : ''}
                              </span>
                              {i === 0 ? (
                                <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300">Current</span>
                              ) : v.action !== 'delete' ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void restore(r.key, v)}
                                  className="min-h-8 px-2.5 rounded-lg border border-primary/30 bg-primary/10 text-primary text-[10px] font-black uppercase tracking-wider disabled:opacity-50"
                                >
                                  Bring back this version
                                </button>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          {deletedCount > 0 && (
            <div className="border-t border-border px-4 py-2.5">
              <button type="button" onClick={() => setShowDeleted((v) => !v)} className="text-[11px] font-bold text-muted-foreground hover:text-foreground">
                {showDeleted ? 'Hide deleted records' : `Show deleted records (${deletedCount})`}
              </button>
            </div>
          )}
        </div>
      </div>
    </FinanceModalPortal>
  );
}
