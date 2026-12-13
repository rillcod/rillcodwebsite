'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowsRightLeftIcon,
  ArrowPathIcon,
  ExclamationTriangleIcon,
  MagnifyingGlassIcon,
  TrashIcon,
  UserPlusIcon,
  XMarkIcon,
} from '@/lib/icons';
import { generateTempPassword } from '@/lib/utils/password';

type SwapTeacherRow = {
  id: string;
  full_name: string;
  email: string;
  is_active?: boolean;
};

type ImpactPreview = {
  classCount: number;
  studentCount: number;
  classes: Array<{
    id: string;
    name: string;
    school_id: string | null;
    school_name: string | null;
    current_students: number;
  }>;
  schools: Array<{ id: string; name: string }>;
  teacherMetrics?: Record<string, { classCount: number; schoolCount: number; sameSchool: boolean }>;
};

export interface TeacherSwapResult {
  classesMoved: number;
  schoolsSynced: number;
  replacementName: string | null;
  outgoingAction: 'keep' | 'deactivate' | 'remove';
  exchanged?: boolean;
  credentials: { name: string; email: string; tempPassword: string; phone?: string } | null;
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
  const [mode, setMode] = useState<'existing' | 'exchange' | 'new' | 'unassign'>(
    otherTeachers.length > 0 ? 'existing' : 'new',
  );
  const [replacementId, setReplacementId] = useState<string>(otherTeachers[0]?.id ?? '');
  const [teacherSearch, setTeacherSearch] = useState('');
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(schoolScope?.id ?? '');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPassword, setNewPassword] = useState(() => generateTempPassword());
  const [outgoingAction, setOutgoingAction] = useState<'keep' | 'deactivate' | 'remove'>(
    schoolScope ? 'keep' : 'deactivate',
  );
  const [impact, setImpact] = useState<ImpactPreview | null>(null);
  const [loadingImpact, setLoadingImpact] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Load live impact preview (exact classes, students & schools affected)
  useEffect(() => {
    let cancelled = false;
    setLoadingImpact(true);
    const params = new URLSearchParams({ teacherId: teacher.id });
    if (selectedSchoolId) params.set('schoolId', selectedSchoolId);
    fetch(`/api/admin/teachers/swap?${params.toString()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && json && typeof json.classCount === 'number') {
          const parsed = json as ImpactPreview;
          setImpact(parsed);
          // Smart default: if outgoing teacher has 0 classes, jump straight to Unassign/Delete cleanly
          if (parsed.classCount === 0 && !selectedSchoolId) {
            setMode('unassign');
          } else if (parsed.teacherMetrics && otherTeachers.length > 0) {
            // Auto-pick the best match (same school first, then lightest class load)
            const best = [...otherTeachers].sort((a, b) => {
              const ma = parsed.teacherMetrics?.[a.id] ?? { classCount: 0, schoolCount: 0, sameSchool: false };
              const mb = parsed.teacherMetrics?.[b.id] ?? { classCount: 0, schoolCount: 0, sameSchool: false };
              if (ma.sameSchool !== mb.sameSchool) return ma.sameSchool ? -1 : 1;
              return ma.classCount - mb.classCount;
            })[0];
            if (best) setReplacementId(best.id);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingImpact(false);
      });
    return () => {
      cancelled = true;
    };
  }, [teacher.id, selectedSchoolId]);

  const filteredTeachers = useMemo(() => {
    const q = teacherSearch.trim().toLowerCase();
    const metrics = impact?.teacherMetrics ?? {};
    const list = q
      ? otherTeachers.filter(
          (t) =>
            t.full_name.toLowerCase().includes(q) ||
            t.email.toLowerCase().includes(q),
        )
      : [...otherTeachers];
    return list.sort((a, b) => {
      const ma = metrics[a.id] ?? { classCount: 0, schoolCount: 0, sameSchool: false };
      const mb = metrics[b.id] ?? { classCount: 0, schoolCount: 0, sameSchool: false };
      if (ma.sameSchool !== mb.sameSchool) return ma.sameSchool ? -1 : 1;
      return ma.classCount - mb.classCount;
    });
  }, [otherTeachers, teacherSearch, impact?.teacherMetrics]);

  const selectedReplacement = useMemo(
    () => otherTeachers.find((t) => t.id === replacementId) ?? null,
    [otherTeachers, replacementId],
  );
  const selectedReplacementMetrics = selectedReplacement
    ? (impact?.teacherMetrics?.[selectedReplacement.id] ?? { classCount: 0, schoolCount: 0, sameSchool: false })
    : null;

  const effectiveOutgoingAction: 'keep' | 'deactivate' | 'remove' =
    mode === 'exchange' ? 'keep' : outgoingAction;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if ((mode === 'existing' || mode === 'exchange') && !replacementId) {
      setError(
        mode === 'exchange'
          ? 'Pick the teacher to exchange schools and classes with.'
          : 'Pick the teacher who should take over.',
      );
      return;
    }
    if (mode === 'new' && (!newName.trim() || !newEmail.trim())) {
      setError('Enter the new replacement teacher’s full name and email.');
      return;
    }
    if (
      effectiveOutgoingAction === 'remove' &&
      !confirm(
        `Permanently delete ${teacher.full_name} after handing over their ${impact?.classCount ?? 0} class(es)? Their login will be removed cleanly, while all students, scores, reports, and lesson plans stay 100% safe.`,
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
          schoolId: selectedSchoolId || undefined,
          mode,
          replacementTeacherId:
            mode === 'existing' || mode === 'exchange' ? replacementId : undefined,
          newTeacher:
            mode === 'new'
              ? {
                  full_name: newName.trim(),
                  email: newEmail.trim(),
                  phone: newPhone.trim() || undefined,
                  password: newPassword.trim() || undefined,
                }
              : undefined,
          outgoingAction: effectiveOutgoingAction,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not complete teacher swap.');
      onComplete({
        classesMoved: Number(json.classesMoved ?? 0),
        schoolsSynced: Number(json.schoolsSynced ?? 0),
        replacementName: json.replacementName ?? null,
        outgoingAction: effectiveOutgoingAction,
        exchanged: Boolean(json.exchanged),
        credentials: json.credentials ?? null,
      });
    } catch (err: any) {
      setError(err?.message || 'Could not complete teacher swap.');
    } finally {
      setBusy(false);
    }
  };

  const firstName = teacher.full_name.split(' ')[0] || 'Teacher';

  return (
    <div className="mobile-native-dialog fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="absolute inset-0 bg-foreground/40 backdrop-blur-sm"
        onClick={() => {
          if (!busy) onClose();
        }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Swap, Exchange, Replace, or Delete Teacher"
        className="relative w-full sm:max-w-xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
      >
        {/* Mobile handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-muted-foreground/30" />
        </div>

        {/* Pinned Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-black text-foreground flex items-center gap-2">
              <ArrowsRightLeftIcon className="h-4 w-4 text-primary shrink-0" />
              Swap, Exchange or Remove Teacher
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Safely hand over <strong className="text-foreground">{teacher.full_name}</strong>’s classes, learners, and reports — zero data loss.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close swap teacher dialog"
            className="rounded-xl p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground shrink-0"
          >
            <XMarkIcon className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form
          id="teacher-swap-form"
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-5"
        >
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
              <ExclamationTriangleIcon className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Live Impact Preview */}
          <div className="rounded-2xl border border-border bg-muted/30 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                Handover Impact Preview
              </span>
              {!schoolScope && impact && impact.schools.length > 1 && (
                <select
                  aria-label="Scope swap to specific school"
                  value={selectedSchoolId}
                  onChange={(e) => {
                    const nextSid = e.target.value;
                    setSelectedSchoolId(nextSid);
                    if (nextSid && outgoingAction === 'remove') setOutgoingAction('keep');
                  }}
                  className="h-7 rounded-lg border border-border bg-card px-2 text-[11px] font-bold text-foreground focus:border-primary focus:outline-none"
                >
                  <option value="">All Schools ({impact.schools.length})</option>
                  {impact.schools.map((s) => (
                    <option key={s.id} value={s.id}>
                      Only {s.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {loadingImpact ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground py-1">
                <ArrowPathIcon className="h-3.5 w-3.5 animate-spin text-primary" />
                Checking classes &amp; students…
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-xl bg-card border border-border px-2.5 py-2">
                    <p className="text-[10px] font-bold uppercase text-muted-foreground">Classes</p>
                    <p className="text-base font-black text-foreground tabular-nums">{impact?.classCount ?? 0}</p>
                  </div>
                  <div className="rounded-xl bg-card border border-border px-2.5 py-2">
                    <p className="text-[10px] font-bold uppercase text-muted-foreground">Students</p>
                    <p className="text-base font-black text-foreground tabular-nums">{impact?.studentCount ?? 0}</p>
                  </div>
                  <div className="rounded-xl bg-card border border-border px-2.5 py-2">
                    <p className="text-[10px] font-bold uppercase text-muted-foreground">Schools</p>
                    <p className="text-base font-black text-foreground tabular-nums">
                      {selectedSchoolId ? 1 : (impact?.schools.length || assignedSchoolNames.length)}
                    </p>
                  </div>
                </div>
                {impact && impact.classes.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {impact.classes.slice(0, 6).map((c) => (
                      <span
                        key={c.id}
                        className="inline-flex items-center px-2 py-0.5 rounded-md bg-card border border-border text-[10px] font-bold text-foreground"
                      >
                        {c.name} ({c.current_students})
                      </span>
                    ))}
                    {impact.classes.length > 6 && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-muted text-[10px] font-bold text-muted-foreground">
                        +{impact.classes.length - 6} more
                      </span>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Step 1: Choose operation mode */}
          <div className="space-y-2.5">
            <label className="block text-xs font-black uppercase tracking-wider text-muted-foreground">
              1. Choose Action for {firstName}’s Classes
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode('existing')}
                className={`rounded-xl border p-2.5 text-left transition-colors ${
                  mode === 'existing'
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted'
                }`}
              >
                <p className="text-xs font-black">Handover to Staff</p>
                <p className="text-[10px] mt-0.5 opacity-80">1-way move to existing teacher</p>
              </button>
              <button
                type="button"
                onClick={() => setMode('exchange')}
                className={`rounded-xl border p-2.5 text-left transition-colors ${
                  mode === 'exchange'
                    ? 'border-emerald-500 bg-emerald-500/10 text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted'
                }`}
              >
                <p className="text-xs font-black flex items-center gap-1">
                  <ArrowsRightLeftIcon className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  2-Way Exchange
                </p>
                <p className="text-[10px] mt-0.5 opacity-80">Trade classes &amp; schools ↔</p>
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
                  <UserPlusIcon className="h-3.5 w-3.5 text-primary" /> New Replacement
                </p>
                <p className="text-[10px] mt-0.5 opacity-80">Create fresh account &amp; swap</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('unassign');
                  if (outgoingAction === 'keep' && !selectedSchoolId) setOutgoingAction('remove');
                }}
                className={`rounded-xl border p-2.5 text-left transition-colors ${
                  mode === 'unassign'
                    ? 'border-amber-500 bg-amber-500/10 text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted'
                }`}
              >
                <p className="text-xs font-black">Unassign / Delete</p>
                <p className="text-[10px] mt-0.5 opacity-80">Detach classes, keep students</p>
              </button>
            </div>

            {(mode === 'existing' || mode === 'exchange') && (
              <div className="pt-1 space-y-2">
                {otherTeachers.length === 0 ? (
                  <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">
                    No other active teachers exist yet. Choose <strong>New Replacement</strong> above to create one right now.
                  </p>
                ) : (
                  <>
                    {otherTeachers.length > 5 && (
                      <div className="relative">
                        <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                        <input
                          type="text"
                          aria-label="Filter replacement teachers"
                          value={teacherSearch}
                          onChange={(e) => setTeacherSearch(e.target.value)}
                          placeholder="Search teacher by name or email…"
                          className="w-full pl-8 pr-3 py-2 rounded-xl border border-border bg-background text-xs text-foreground focus:border-primary focus:outline-none"
                        />
                      </div>
                    )}
                    <select
                      aria-label={mode === 'exchange' ? 'Select teacher to exchange with' : 'Select replacement teacher'}
                      value={replacementId}
                      onChange={(e) => setReplacementId(e.target.value)}
                      className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                    >
                      {filteredTeachers.map((t) => {
                        const m = impact?.teacherMetrics?.[t.id] ?? { classCount: 0, schoolCount: 0, sameSchool: false };
                        const tag = m.sameSchool
                          ? `★ Same school · ${m.classCount} cls`
                          : m.classCount === 0
                          ? 'Available · 0 cls'
                          : `${m.classCount} cls · ${m.schoolCount} sch`;
                        return (
                          <option key={t.id} value={t.id}>
                            {t.full_name} — {tag}{t.is_active === false ? ' (Inactive)' : ''}
                          </option>
                        );
                      })}
                    </select>
                    {selectedReplacement && selectedReplacementMetrics && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {mode === 'exchange' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 font-bold text-emerald-800 dark:text-emerald-300">
                            {firstName} ({impact?.classCount ?? 0} cls) ↔ {selectedReplacement.full_name.split(' ')[0]} ({selectedReplacementMetrics.classCount} cls)
                          </span>
                        ) : selectedReplacementMetrics.sameSchool ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 font-bold text-emerald-700 dark:text-emerald-300">
                            ★ Best Match: already deployed at this school ({selectedReplacementMetrics.classCount} classes)
                          </span>
                        ) : selectedReplacementMetrics.classCount + (impact?.classCount ?? 0) >= 8 ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30 font-bold text-amber-800 dark:text-amber-300">
                            ⚠ Heavy load warning: will hold {selectedReplacementMetrics.classCount + (impact?.classCount ?? 0)} classes after handover
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted border border-border font-semibold text-muted-foreground">
                            After handover: {selectedReplacementMetrics.classCount + (impact?.classCount ?? 0)} total classes
                          </span>
                        )}
                      </div>
                    )}
                  </>
                )}
                <p className="text-[11px] text-muted-foreground">
                  {mode === 'exchange'
                    ? `Both teachers stay active — ${firstName} and the selected teacher trade their classes and school assignments simultaneously.`
                    : `The replacement teacher is automatically deployed to ${selectedSchoolId ? 'the selected school' : `${firstName}’s schools`} and receives all listed classes.`}
                </p>
              </div>
            )}

            {mode === 'new' && (
              <div className="space-y-2.5 rounded-xl border border-border bg-muted/25 p-3">
                <p className="text-[11px] text-muted-foreground">
                  Creates a brand-new login for the incoming replacement teacher and hands over all schools &amp; classes immediately.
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
                    placeholder="Phone / WhatsApp (optional)"
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                  />
                  <div className="flex gap-1.5">
                    <input
                      aria-label="New teacher temporary password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Temp password"
                      className="flex-1 min-w-0 rounded-xl border border-border bg-background px-3 py-2 text-sm font-mono text-foreground"
                    />
                    <button
                      type="button"
                      onClick={() => setNewPassword(generateTempPassword())}
                      className="px-2.5 rounded-xl border border-border bg-card hover:bg-muted text-[11px] font-bold text-primary shrink-0"
                    >
                      New
                    </button>
                  </div>
                </div>
              </div>
            )}

            {mode === 'unassign' && (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                Classes stay active with no teacher assigned yet. Every student, score, exam, and published report remains 100% intact.
              </p>
            )}
          </div>

          {/* Step 2: Outgoing Teacher Account (not needed in 2-way exchange) */}
          {mode !== 'exchange' && (
            <div className="space-y-2.5">
              <label className="block text-xs font-black uppercase tracking-wider text-muted-foreground">
                2. What Happens to {firstName}’s Account?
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
                  disabled={Boolean(selectedSchoolId)}
                  onClick={() => setOutgoingAction('remove')}
                  title={selectedSchoolId ? 'Switch scope to All Schools to permanently delete this account' : undefined}
                  className={`rounded-xl border p-2.5 text-left transition-colors disabled:opacity-40 ${
                    outgoingAction === 'remove'
                      ? 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted'
                  }`}
                >
                  <p className="text-xs font-black flex items-center gap-1">
                    <TrashIcon className="h-3.5 w-3.5" /> Delete Account
                  </p>
                  <p className="text-[10px] mt-0.5 opacity-80">Remove login cleanly</p>
                </button>
              </div>
              {outgoingAction === 'remove' && (
                <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                  Permanent removal: {teacher.full_name}’s login will be deleted after their {impact?.classCount ?? 0} class(es) are safely handed over. Students and reports are never deleted.
                </p>
              )}
            </div>
          )}
        </form>

        {/* Pinned Sticky Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-border bg-card shrink-0">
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
            form="teacher-swap-form"
            disabled={busy || ((mode === 'existing' || mode === 'exchange') && otherTeachers.length === 0)}
            className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-5 py-2 text-xs font-black text-white shadow-sm disabled:opacity-50 ${
              effectiveOutgoingAction === 'remove'
                ? 'bg-rose-700 hover:bg-rose-800'
                : mode === 'exchange'
                ? 'bg-emerald-700 hover:bg-emerald-800'
                : 'bg-primary hover:opacity-90'
            }`}
          >
            {busy ? (
              <>
                <ArrowPathIcon className="h-4 w-4 animate-spin" /> Processing…
              </>
            ) : mode === 'exchange' ? (
              <>
                <ArrowsRightLeftIcon className="h-4 w-4" /> Exchange Classes ↔
              </>
            ) : effectiveOutgoingAction === 'remove' ? (
              <>
                <TrashIcon className="h-4 w-4" /> Handover &amp; Delete
              </>
            ) : (
              <>
                <ArrowsRightLeftIcon className="h-4 w-4" /> Confirm Swap
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
