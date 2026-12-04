'use client';

import { useState } from 'react';
import {
  ArrowsRightLeftIcon,
  ArrowPathIcon,
  ExclamationTriangleIcon,
  TrashIcon,
  UserPlusIcon,
  XMarkIcon,
} from '@/lib/icons';

type SwapTeacherRow = {
  id: string;
  full_name: string;
  email: string;
  is_active?: boolean;
};

export interface TeacherSwapResult {
  classesMoved: number;
  schoolsSynced: number;
  replacementName: string | null;
  outgoingAction: 'keep' | 'deactivate' | 'remove';
  credentials: { name: string; email: string; tempPassword: string } | null;
}

interface TeacherSwapModalProps {
  teacher: SwapTeacherRow;
  assignedSchoolNames: string[];
  otherTeachers: SwapTeacherRow[];
  /** When opened from a specific School, scope the swap to that school's classes. */
  schoolScope?: { id: string; name: string } | null;
  onClose: () => void;
  onComplete: (result: TeacherSwapResult) => void;
}

export function TeacherSwapModal({
  teacher,
  assignedSchoolNames,
  otherTeachers,
  schoolScope = null,
  onClose,
  onComplete,
}: TeacherSwapModalProps) {
  const [mode, setMode] = useState<'existing' | 'new' | 'unassign'>(
    otherTeachers.length > 0 ? 'existing' : 'new',
  );
  const [replacementId, setReplacementId] = useState<string>(otherTeachers[0]?.id ?? '');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [outgoingAction, setOutgoingAction] = useState<'keep' | 'deactivate' | 'remove'>(
    schoolScope ? 'keep' : 'deactivate',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (mode === 'existing' && !replacementId) {
      setError('Pick the teacher who should take over.');
      return;
    }
    if (mode === 'new' && (!newName.trim() || !newEmail.trim())) {
      setError('Enter the new teacher’s full name and email.');
      return;
    }
    if (
      outgoingAction === 'remove' &&
      !confirm(
        `Permanently remove ${teacher.full_name} after handing over their classes? Their login will be deleted, while all students, reports, and lessons stay safe.`,
      )
    ) {
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/admin/teachers/swap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outgoingTeacherId: teacher.id,
          schoolId: schoolScope?.id || undefined,
          mode,
          replacementTeacherId: mode === 'existing' ? replacementId : undefined,
          newTeacher:
            mode === 'new'
              ? {
                  full_name: newName.trim(),
                  email: newEmail.trim(),
                  phone: newPhone.trim() || undefined,
                  password: newPassword.trim() || undefined,
                }
              : undefined,
          outgoingAction,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not complete teacher swap.');
      onComplete({
        classesMoved: Number(json.classesMoved ?? 0),
        schoolsSynced: Number(json.schoolsSynced ?? 0),
        replacementName: json.replacementName ?? null,
        outgoingAction,
        credentials: json.credentials ?? null,
      });
    } catch (err: any) {
      setError(err?.message || 'Could not complete teacher swap.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mobile-native-dialog fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-foreground/40 backdrop-blur-sm"
        onClick={() => { if (!busy) onClose(); }}
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-border bg-card shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border p-5">
          <div className="min-w-0">
            <h2 className="text-base font-black text-foreground flex items-center gap-2">
              <ArrowsRightLeftIcon className="h-4 w-4 text-primary shrink-0" />
              Swap or Remove Teacher
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Hand over <strong className="text-foreground">{teacher.full_name}</strong>’s classes, reports, and lesson plans safely — nothing in the system breaks.
            </p>
            {assignedSchoolNames.length > 0 && (
              <p className="mt-1 text-[11px] font-semibold text-primary truncate">
                Schools: {assignedSchoolNames.join(' · ')}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close swap teacher dialog"
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <XMarkIcon className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
              <ExclamationTriangleIcon className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Step 1: Who takes over? */}
          <div className="space-y-2.5">
            <label className="block text-xs font-black uppercase tracking-wider text-muted-foreground">
              1. Who should take over {teacher.full_name.split(' ')[0]}’s classes?
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setMode('existing')}
                className={`rounded-xl border p-2.5 text-left transition-colors ${
                  mode === 'existing'
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted'
                }`}
              >
                <p className="text-xs font-black">Existing Teacher</p>
                <p className="text-[10px] mt-0.5 opacity-80">Swap to current staff</p>
              </button>
              <button
                type="button"
                onClick={() => setMode('new')}
                className={`rounded-xl border p-2.5 text-left transition-colors ${
                  mode === 'new'
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted'
                }`}
              >
                <p className="text-xs font-black flex items-center gap-1">
                  <UserPlusIcon className="h-3.5 w-3.5 text-primary" /> New Teacher
                </p>
                <p className="text-[10px] mt-0.5 opacity-80">Fresh account &amp; details</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('unassign');
                  if (outgoingAction === 'keep') setOutgoingAction('remove');
                }}
                className={`rounded-xl border p-2.5 text-left transition-colors ${
                  mode === 'unassign'
                    ? 'border-amber-500 bg-amber-500/10 text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted'
                }`}
              >
                <p className="text-xs font-black">No Replacement</p>
                <p className="text-[10px] mt-0.5 opacity-80">Leave classes open</p>
              </button>
            </div>

            {mode === 'existing' && (
              <div className="pt-1">
                {otherTeachers.length === 0 ? (
                  <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">
                    No other teachers exist yet. Choose <strong>New Teacher</strong> above to create a replacement right now.
                  </p>
                ) : (
                  <select
                    aria-label="Select replacement teacher"
                    value={replacementId}
                    onChange={(e) => setReplacementId(e.target.value)}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                  >
                    {otherTeachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.full_name} ({t.email}){t.is_active === false ? ' — Inactive' : ''}
                      </option>
                    ))}
                  </select>
                )}
                <p className="mt-1.5 text-[11px] text-muted-foreground">
                  The replacement teacher will automatically be deployed to all of {teacher.full_name.split(' ')[0]}’s schools.
                </p>
              </div>
            )}

            {mode === 'new' && (
              <div className="space-y-2.5 rounded-xl border border-border bg-muted/25 p-3">
                <p className="text-[11px] text-muted-foreground">
                  Creates a brand-new login for the incoming teacher with their own details and hands over all schools &amp; classes immediately.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    aria-label="New teacher full name"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Full name *"
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                  />
                  <input
                    aria-label="New teacher email"
                    required
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="Email address *"
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                  />
                  <input
                    aria-label="New teacher phone"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="Phone (optional)"
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                  />
                  <input
                    aria-label="New teacher temporary password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Temp password (auto if blank)"
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                  />
                </div>
              </div>
            )}

            {mode === 'unassign' && (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                Classes will stay active with no teacher assigned yet. All students, scores, exams, and published reports remain completely intact.
              </p>
            )}
          </div>

          {/* Step 2: What happens to outgoing teacher? */}
          <div className="space-y-2.5">
            <label className="block text-xs font-black uppercase tracking-wider text-muted-foreground">
              2. What should happen to {teacher.full_name.split(' ')[0]}’s account?
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setOutgoingAction('keep')}
                className={`rounded-xl border p-2.5 text-left transition-colors ${
                  outgoingAction === 'keep'
                    ? 'border-emerald-500 bg-emerald-500/10 text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted'
                }`}
              >
                <p className="text-xs font-black">Keep Active</p>
                <p className="text-[10px] mt-0.5 opacity-80">Reassign elsewhere</p>
              </button>
              <button
                type="button"
                onClick={() => setOutgoingAction('deactivate')}
                className={`rounded-xl border p-2.5 text-left transition-colors ${
                  outgoingAction === 'deactivate'
                    ? 'border-amber-500 bg-amber-500/10 text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted'
                }`}
              >
                <p className="text-xs font-black">Deactivate</p>
                <p className="text-[10px] mt-0.5 opacity-80">Pause login access</p>
              </button>
              <button
                type="button"
                onClick={() => setOutgoingAction('remove')}
                className={`rounded-xl border p-2.5 text-left transition-colors ${
                  outgoingAction === 'remove'
                    ? 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted'
                }`}
              >
                <p className="text-xs font-black flex items-center gap-1">
                  <TrashIcon className="h-3.5 w-3.5" /> Remove Entirely
                </p>
                <p className="text-[10px] mt-0.5 opacity-80">Delete login cleanly</p>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="min-h-10 rounded-xl border border-border bg-background px-4 py-2 text-xs font-bold text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || (mode === 'existing' && otherTeachers.length === 0)}
              className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-5 py-2 text-xs font-black text-white shadow-sm disabled:opacity-50 ${
                outgoingAction === 'remove'
                  ? 'bg-rose-700 hover:bg-rose-800'
                  : 'bg-primary hover:opacity-90'
              }`}
            >
              {busy && <ArrowPathIcon className="h-4 w-4 animate-spin" />}
              {busy
                ? 'Processing…'
                : outgoingAction === 'remove'
                  ? mode === 'unassign'
                    ? 'Detach & Remove Teacher'
                    : 'Swap & Remove Teacher'
                  : mode === 'new'
                    ? 'Create & Swap Teacher'
                    : 'Complete Swap'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
