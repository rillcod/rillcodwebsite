'use client';

import { useCallback, useState } from 'react';
import { useOfficeOptional, useOfficeReload } from './OfficeContext';

interface StaffRow {
  id: string;
  fullName: string;
  role: 'admin' | 'teacher';
  score: number;
  activeCases: number;
  maxActiveCases: number;
  isAvailable: boolean;
  isPrimaryDuty: boolean;
  isBackupDuty: boolean;
  teachesWithinMinutes?: number | null;
  reasons: string[];
}

interface DutyBoard {
  expectedActiveStaff: number;
  staffingDifference: number;
  totalEligible: number;
  available: number;
  atCapacity: number;
  primaryDuty: number;
  backupDuty: number;
  ranked: StaffRow[];
  selected: StaffRow | null;
  warnings: string[];
}

type Props = { embedded?: boolean };

export function DutyBoardPanel({ embedded = false }: Props) {
  const office = useOfficeOptional();
  const [board, setBoard] = useState<DutyBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState('');
  const [hours, setHours] = useState(8);

  const notify = office?.notifyOfficeChange;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/admin/operations-duty', { cache: 'no-store' });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Unable to load duty board.');
      setBoard(json.data);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load duty board.');
    } finally {
      setLoading(false);
    }
  }, []);

  useOfficeReload(['duty', 'cases', 'desk'], load);

  async function updateAvailability(row: StaffRow) {
    setSaving(row.id);
    setError('');
    try {
      const response = await fetch('/api/admin/operations-duty', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: row.id, isAvailable: !row.isAvailable }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || 'Unable to update availability.');
      await load();
      notify?.('duty');
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Unable to update availability.');
    } finally {
      setSaving('');
    }
  }

  async function startDuty(row: StaffRow, isPrimary: boolean) {
    setSaving(row.id);
    setError('');
    try {
      const response = await fetch('/api/admin/operations-duty', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ staffId: row.id, dutyKind: 'general_service', hours, isPrimary }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || 'Unable to start duty.');
      await load();
      notify?.('duty');
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Unable to start duty.');
    } finally {
      setSaving('');
    }
  }

  return (
    <div className={embedded ? 'space-y-6' : 'mx-auto max-w-6xl space-y-6 p-4 md:p-8'}>
      {!embedded ? (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.25em] text-primary">Operations control</p>
            <h1 className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">Staff duty board</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Built for an eight-person active team, while always using the actual active staff found in the database.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            Choose who is on duty, and who is away.
          </p>
          {office && (office.summary?.unassigned ?? 0) > 0 ? (
            <button
              type="button"
              onClick={() => office.setWorkspace('cases')}
              className="min-h-11 touch-manipulation rounded-xl bg-primary px-4 py-2 text-sm font-black text-primary-foreground"
            >
              Assign {office.summary?.unassigned} waiting requests
            </button>
          ) : null}
        </div>
      )}

      {loading && !board ? <p className="text-sm text-muted-foreground">Loading staff…</p> : null}
      {error ? <p role="alert" className="rounded-xl bg-red-500/10 p-4 text-sm text-red-600 dark:text-red-400">{error}</p> : null}
      {board ? (
        <>
          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            <Metric label="Active staff" value={`${board.totalEligible}/${board.expectedActiveStaff}`} />
            <Metric label="Available now" value={board.available} />
            <Metric label="Fully busy" value={board.atCapacity} />
            <Metric label="Next request goes to" value={board.selected?.fullName || 'Admin review'} />
          </div>

          {board.warnings.map((warning) => (
            <p key={warning} className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
              {warning}
            </p>
          ))}

          <div className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="border-b border-border p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-bold">Who gets the next request</h2>
                <label className="flex items-center gap-2 text-sm">Duty lasts
                  <select value={hours} onChange={(event) => setHours(Number(event.target.value))} className="min-h-11 rounded-xl border border-border bg-background px-3 text-sm">
                    {[2, 4, 8, 12, 24].map((value) => <option key={value} value={value}>{value} hours</option>)}
                  </select>
                </label>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                The first person on the list gets it. Complaints always go to an administrator.
              </p>
            </div>
            <div className="divide-y divide-border">
              {board.ranked.map((row, index) => (
                <div key={row.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:p-5 sm:flex-wrap sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-black">
                      {index + 1}. {row.fullName}{' '}
                      <span className="ml-1 text-sm font-normal text-muted-foreground">{row.role === 'admin' ? 'Administrator' : 'Teacher'}</span>
                      {row.isPrimaryDuty || row.isBackupDuty ? (
                        <span className="ml-2 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200">{row.isPrimaryDuty ? 'On duty' : 'Backup'}</span>
                      ) : null}
                      {!row.isAvailable ? <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">Away</span> : null}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {row.activeCases}/{row.maxActiveCases} open requests
                      {row.teachesWithinMinutes != null ? ` · teaches in ${row.teachesWithinMinutes} minutes` : ''}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">{row.reasons.join(' · ') || 'available by default'}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={saving !== ''}
                      onClick={() => void updateAvailability(row)}
                      className="min-h-11 touch-manipulation rounded-lg bg-muted px-3 py-2 text-xs font-black"
                    >
                      {row.isAvailable ? 'Mark away' : 'Mark available'}
                    </button>
                    <button
                      type="button"
                      disabled={saving !== ''}
                      onClick={() => void startDuty(row, false)}
                      className="min-h-11 touch-manipulation rounded-lg border border-primary px-3 py-2 text-xs font-black text-primary"
                    >
                      Set as backup
                    </button>
                    <button
                      type="button"
                      disabled={saving !== ''}
                      onClick={() => void startDuty(row, true)}
                      className="min-h-11 touch-manipulation rounded-lg bg-primary px-3 py-2 text-xs font-black text-primary-foreground"
                    >
                      Put on duty
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {office ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => office.setWorkspace('cases')}
                className="min-h-11 touch-manipulation rounded-xl border border-border px-4 py-2 text-sm font-bold"
              >
                Help Requests
              </button>
              <button
                type="button"
                onClick={() => office.setWorkspace('feedback')}
                className="min-h-11 touch-manipulation rounded-xl border border-border px-4 py-2 text-sm font-bold"
              >
                Feedback
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <p className="text-xs font-bold uppercase text-muted-foreground">{label}</p>
      <p className="mt-1 break-words text-lg font-bold sm:text-2xl">{value}</p>
    </div>
  );
}
