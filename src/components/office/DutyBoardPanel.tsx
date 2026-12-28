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
      {!embedded && <h1 className="text-xl font-bold text-foreground">Who is on duty</h1>}
      {office && (office.summary?.unassigned ?? 0) > 0 && (
        <button type="button" onClick={() => office.setWorkspace('cases')} className="min-h-11 w-full rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-left text-sm font-semibold text-foreground">
          {office.summary?.unassigned} {office.summary?.unassigned === 1 ? 'request has nobody on it' : 'requests have nobody on them'}. Choose someone
        </button>
      )}

      {loading && !board ? <p className="text-sm text-muted-foreground">Loading staff…</p> : null}
      {error ? <p role="alert" className="rounded-xl bg-red-500/10 p-4 text-sm text-red-600 dark:text-red-400">{error}</p> : null}
      {board ? (
        <>
          <div className="rounded-2xl border border-sky-500/40 bg-sky-500/10 p-4">
            <p className="text-sm text-foreground">The next request goes to</p>
            <p className="break-words text-2xl font-bold text-foreground">{board.selected?.fullName || 'The office'}</p>
            <p className="mt-1 text-sm text-foreground">{board.available} of {board.totalEligible} staff can take requests{board.atCapacity ? `. ${board.atCapacity} already ${board.atCapacity === 1 ? 'has' : 'have'} enough` : ''}</p>
          </div>

          {board.warnings.map((warning) => (
            <p key={warning} className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
              {warning}
            </p>
          ))}

          <div className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="border-b border-border p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-bold">Staff, in order</h2>
                <label className="flex items-center gap-2 text-sm">Duty lasts
                  <select value={hours} onChange={(event) => setHours(Number(event.target.value))} className="min-h-11 rounded-xl border border-border bg-background px-3 text-sm">
                    {[2, 4, 8, 12, 24].map((value) => <option key={value} value={value}>{value} hours</option>)}
                  </select>
                </label>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">Complaints always go to the office.</p>
            </div>
            <div className="divide-y divide-border">
              {board.ranked.map((row, index) => (
                <div key={row.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:p-5 sm:flex-wrap sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-bold">
                      {index + 1}. {row.fullName}{' '}
                      <span className="ml-1 text-sm font-normal text-muted-foreground">{row.role === 'admin' ? 'Administrator' : 'Teacher'}</span>
                      {row.isPrimaryDuty || row.isBackupDuty ? (
                        <span className="ml-2 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200">{row.isPrimaryDuty ? 'On duty' : 'Backup'}</span>
                      ) : null}
                      {!row.isAvailable ? <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">Away</span> : null}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {row.activeCases === 0 ? 'No open requests' : `${row.activeCases} open ${row.activeCases === 1 ? 'request' : 'requests'}`}{row.activeCases >= row.maxActiveCases ? ', that is enough for now' : ''}
                      {row.teachesWithinMinutes != null ? `. Teaches in ${row.teachesWithinMinutes} minutes` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={saving !== ''}
                      onClick={() => void updateAvailability(row)}
                      className="min-h-11 touch-manipulation rounded-lg bg-muted px-3 py-2 text-sm font-semibold"
                    >
                      {row.isAvailable ? 'Is away' : 'Is back'}
                    </button>
                    <button
                      type="button"
                      disabled={saving !== ''}
                      onClick={() => void startDuty(row, false)}
                      className="min-h-11 touch-manipulation rounded-lg border border-primary px-3 py-2 text-sm font-semibold text-primary"
                    >
                      Make backup
                    </button>
                    <button
                      type="button"
                      disabled={saving !== ''}
                      onClick={() => void startDuty(row, true)}
                      className="min-h-11 touch-manipulation rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
                    >
                      Put on duty
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

        </>
      ) : null}
    </div>
  );
}
