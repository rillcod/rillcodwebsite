'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AcademicCapIcon, CheckCircleIcon, ExclamationTriangleIcon, XMarkIcon } from '@/lib/icons';
import { parseBandLabel } from '@/lib/classes/naming';

export interface RolloverClassItem {
  id: string;
  name: string;
  school_name?: string | null;
  confirmed_students: number;
  unconfirmed_students: number;
}

interface SessionRolloverModalProps {
  open: boolean;
  initialMode?: 'confirm' | 'promote';
  classes: RolloverClassItem[];
  onClose: () => void;
  onCompleted: () => Promise<void> | void;
}

export function SessionRolloverModal({
  open,
  initialMode = 'confirm',
  classes,
  onClose,
  onCompleted,
}: SessionRolloverModalProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<'confirm' | 'promote'>(initialMode);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState('');
  const [results, setResults] = useState<Record<string, { ok: boolean; message: string }>>({});

  useEffect(() => {
    if (!open) return;
    setSelectedIds(new Set(classes.map((c) => c.id)));
    setMode(initialMode);
    setResults({});
    setProgress('');
  }, [open, classes, initialMode]);

  if (!open || typeof document === 'undefined') return null;

  const toggleClass = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const runRollover = async () => {
    const targets = classes.filter((c) => selectedIds.has(c.id));
    if (targets.length === 0 || running) return;
    setRunning(true);
    setResults({});

    for (let i = 0; i < targets.length; i += 1) {
      const cls = targets[i];
      setProgress(
        `${mode === 'promote' ? 'Promoting & confirming' : 'Confirming'} ${i + 1} of ${targets.length}: ${cls.name}…`,
      );
      try {
        if (mode === 'promote') {
          const res = await fetch(`/api/classes/${cls.id}/promote`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ apply: true }),
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok) {
            setResults((prev) => ({
              ...prev,
              [cls.id]: { ok: false, message: json.error || 'Could not promote class' },
            }));
          } else {
            setResults((prev) => ({
              ...prev,
              [cls.id]: { ok: true, message: json.message || `Promoted ${json.promoted ?? 0} students` },
            }));
          }
        } else {
          // Confirm returning students into the active session while keeping past-term reports frozen.
          const listRes = await fetch(`/api/classes/${cls.id}/students?light=1`, { cache: 'no-store' });
          const listJson = await listRes.json().catch(() => ({}));
          if (!listRes.ok) {
            setResults((prev) => ({
              ...prev,
              [cls.id]: { ok: false, message: listJson.error || 'Could not load class students' },
            }));
            continue;
          }
          const allStudents = (listJson.students ?? []) as Array<{
            id: string;
            grade?: string | null;
            session_status?: string | null;
          }>;
          const carryover = allStudents.filter((s) => s.session_status === 'carryover_unconfirmed');
          const unconfirmed = carryover.length > 0
            ? carryover
            : allStudents.filter((s) => s.session_status !== 'confirmed');
          if (unconfirmed.length === 0) {
            setResults((prev) => ({
              ...prev,
              [cls.id]: { ok: true, message: 'Already confirmed for this session' },
            }));
            continue;
          }
          const band = parseBandLabel(cls.name?.split('·').pop()?.trim());
          const fallbackGrade = band ? `${band.lvl} ${band.low}` : '';
          const patchRes = await fetch(`/api/classes/${cls.id}/enroll`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              updates: unconfirmed.map((s) => ({
                studentId: s.id,
                grade: (s.grade || '').trim() || fallbackGrade,
              })).filter((u) => Boolean(u.grade)),
              withdrawStudentIds: [],
              defaultGrade: fallbackGrade || undefined,
            }),
          });
          const patchJson = await patchRes.json().catch(() => ({}));
          if (!patchRes.ok) {
            setResults((prev) => ({
              ...prev,
              [cls.id]: { ok: false, message: patchJson.error || 'Could not confirm returning students' },
            }));
          } else {
            const count = typeof patchJson.updatedCount === 'number' ? patchJson.updatedCount : unconfirmed.length;
            setResults((prev) => ({
              ...prev,
              [cls.id]: {
                ok: true,
                message: `Confirmed ${count} returning student${count === 1 ? '' : 's'}`,
              },
            }));
          }
        }
      } catch (err: any) {
        setResults((prev) => ({
          ...prev,
          [cls.id]: { ok: false, message: err?.message || 'Network error' },
        }));
      }
    }

    setRunning(false);
    setProgress('Rollover complete. Historical reports from previous terms were not modified.');
    await onCompleted();
  };

  return createPortal(
    <div
      className="mobile-native-dialog fixed inset-0 z-[220] flex items-center justify-center bg-foreground/45 p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] backdrop-blur-sm"
      onClick={() => !running && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="New Session Rollover Wizard"
        className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border bg-primary/5 px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <AcademicCapIcon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-black uppercase tracking-wider text-foreground">
                New Session Rollover Wizard
              </h2>
              <p className="text-xs text-muted-foreground">
                Confirm or promote returning students across multiple classes at once. Past reports stay locked and untouched.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={onClose}
            aria-label="Close session rollover wizard"
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
          >
            <XMarkIcon className="h-5 w-5" />
          </button>
        </div>

        <div className="border-b border-border bg-muted/20 px-5 py-3 space-y-2">
          <p className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">
            Choose Rollover Action
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={running}
              onClick={() => setMode('confirm')}
              className={`rounded-xl border p-3 text-left transition-all ${
                mode === 'confirm'
                  ? 'border-primary bg-primary/10 shadow-sm'
                  : 'border-border bg-card hover:bg-muted/40'
              }`}
            >
              <p className="text-xs font-black text-foreground">Confirm Returning Students (New Term)</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Keep students in their current class &amp; grade and mark them active for this term.
              </p>
            </button>
            <button
              type="button"
              disabled={running}
              onClick={() => setMode('promote')}
              className={`rounded-xl border p-3 text-left transition-all ${
                mode === 'promote'
                  ? 'border-primary bg-primary/10 shadow-sm'
                  : 'border-border bg-card hover:bg-muted/40'
              }`}
            >
              <p className="text-xs font-black text-foreground">Smart Promote &amp; Confirm (New Year)</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Advance learners to their next grade/class automatically and confirm them for the new session.
              </p>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-muted-foreground">
              {classes.length} class{classes.length === 1 ? '' : 'es'} with returning students waiting
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={running}
                onClick={() => setSelectedIds(new Set(classes.map((c) => c.id)))}
                className="font-bold text-primary hover:underline disabled:opacity-40"
              >
                Select all
              </button>
              <span className="text-muted-foreground">·</span>
              <button
                type="button"
                disabled={running}
                onClick={() => setSelectedIds(new Set())}
                className="font-bold text-muted-foreground hover:text-foreground disabled:opacity-40"
              >
                Clear
              </button>
            </div>
          </div>

          {classes.map((cls) => {
            const checked = selectedIds.has(cls.id);
            const res = results[cls.id];
            return (
              <label
                key={cls.id}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 transition-colors ${
                  checked ? 'border-primary/40 bg-primary/5' : 'border-border bg-background/50 hover:bg-muted/30'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <input
                    type="checkbox"
                    aria-label={`Select ${cls.name} for rollover`}
                    checked={checked}
                    disabled={running}
                    onChange={() => toggleClass(cls.id)}
                    className="h-4 w-4 rounded border-border accent-primary"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-black text-foreground">{cls.name}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {cls.school_name || 'Partner School'} · {cls.confirmed_students} confirmed ·{' '}
                      <span className="font-bold text-amber-700 dark:text-amber-300">
                        {cls.unconfirmed_students} waiting
                      </span>
                    </p>
                  </div>
                </div>
                {res && (
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-black ${
                      res.ok
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {res.ok ? (
                      <CheckCircleIcon className="h-3.5 w-3.5" />
                    ) : (
                      <ExclamationTriangleIcon className="h-3.5 w-3.5" />
                    )}
                    {res.message}
                  </span>
                )}
              </label>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/20 px-5 py-3.5">
          <p className="text-xs font-semibold text-muted-foreground">
            {progress || `${selectedIds.size} of ${classes.length} classes selected`}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={running}
              onClick={onClose}
              className="rounded-xl border border-border bg-card px-4 py-2 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-40"
            >
              Close
            </button>
            <button
              type="button"
              disabled={running || selectedIds.size === 0}
              onClick={() => void runRollover()}
              className="rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-black text-white shadow-sm disabled:opacity-40"
            >
              {running
                ? 'Working…'
                : mode === 'promote'
                  ? `Promote & Confirm (${selectedIds.size})`
                  : `Confirm Returning (${selectedIds.size})`}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
