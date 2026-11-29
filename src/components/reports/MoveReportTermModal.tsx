'use client';

import { useEffect, useMemo, useState } from 'react';
import BodyPortal, { useOverlayScrollLock } from '@/components/ui/BodyPortal';
import {
  ACADEMIC_TERM_OPTIONS,
  academicYearOptions,
  academicYearStart,
  isFutureAcademicSession,
  liveAcademicSession,
  recentSelectableSessions,
} from '@/lib/reports/academic-period';
import { sessionsMatch } from '@/lib/reports/session-scope';
import { ArrowPathIcon, CheckIcon, ClockIcon, ExclamationTriangleIcon, XMarkIcon } from '@/lib/icons';

export type MovableReportSummary = {
  id: string;
  student_name?: string | null;
  course_name?: string | null;
  report_term?: string | null;
  report_period?: string | null;
  is_published?: boolean | null;
  updated_at?: string | null;
};

export type MovedReportResult = {
  id: string;
  course_name: string;
  report_term: string;
  report_period: string;
  is_published: boolean;
  updated_at: string | null;
  sessionChanged: boolean;
};

type Props = {
  open: boolean;
  report: MovableReportSummary | null;
  studentName?: string | null;
  onClose: () => void;
  onMoved: (result: MovedReportResult) => void;
};

export function MoveReportTermModal({
  open,
  report,
  studentName,
  onClose,
  onMoved,
}: Props) {
  useOverlayScrollLock(open);

  const live = useMemo(() => liveAcademicSession(), []);
  const quickSessions = useMemo(() => recentSelectableSessions(new Date(), 5), []);
  const yearOptions = useMemo(() => academicYearOptions(), []);

  const [courseName, setCourseName] = useState('');
  const [targetTerm, setTargetTerm] = useState('');
  const [targetPeriod, setTargetPeriod] = useState('');
  const [keepPublished, setKeepPublished] = useState(true);
  const [autoYearHint, setAutoYearHint] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [needsDraftOverwriteConfirm, setNeedsDraftOverwriteConfirm] = useState(false);

  useEffect(() => {
    if (!open || !report) return;
    setCourseName(report.course_name ?? '');
    setTargetTerm(report.report_term || live.termLabel);
    setTargetPeriod(report.report_period || live.periodLabel);
    setKeepPublished(Boolean(report.is_published));
    setAutoYearHint('');
    setError('');
    setNeedsDraftOverwriteConfirm(false);
  }, [open, report, live.termLabel, live.periodLabel]);

  if (!open || !report) return null;

  const storedSession = {
    term: report.report_term ?? '',
    period: report.report_period ?? '',
  };
  const nextSession = {
    term: targetTerm.trim(),
    period: targetPeriod.trim(),
  };
  const sessionChanged = !sessionsMatch(storedSession, nextSession);
  const courseChanged = courseName.trim() !== String(report.course_name ?? '').trim();
  const isFutureTarget = Boolean(
    nextSession.term && nextSession.period && isFutureAcademicSession(nextSession.term, nextSession.period),
  );

  const handlePickTerm = (nextTermValue: string) => {
    setTargetTerm(nextTermValue);
    setNeedsDraftOverwriteConfirm(false);
    setError('');
    // Smart auto-year match: if selecting e.g. Third Term while the year is 2026/2027
    // (which hasn't started yet), automatically step back to 2025/2026!
    if (targetPeriod && isFutureAcademicSession(nextTermValue, targetPeriod)) {
      const startY = academicYearStart(targetPeriod);
      if (startY > 2000) {
        const prevPeriod = `${startY - 1}/${startY}`;
        if (!isFutureAcademicSession(nextTermValue, prevPeriod)) {
          setTargetPeriod(prevPeriod);
          setAutoYearHint(
            `Switched Academic Year to ${prevPeriod} automatically because ${nextTermValue} ${targetPeriod} has not started yet.`,
          );
          return;
        }
      }
    }
    setAutoYearHint('');
  };

  const applyQuickSession = (termLabel: string, periodLabel: string) => {
    setTargetTerm(termLabel);
    setTargetPeriod(periodLabel);
    setAutoYearHint('');
    setNeedsDraftOverwriteConfirm(false);
    setError('');
  };

  const submitMove = async (overwriteDraft = false) => {
    if (!courseName.trim()) {
      setError('Course name cannot be empty.');
      return;
    }
    if (!targetTerm.trim() || !targetPeriod.trim()) {
      setError('Choose both the Term and Academic Year.');
      return;
    }
    if (sessionChanged && isFutureTarget) {
      const startY = academicYearStart(targetPeriod);
      const prevY = startY > 2000 ? `${startY - 1}/${startY}` : 'an earlier academic year';
      setError(`${targetTerm} · ${targetPeriod} has not started yet. Pick ${prevY} instead.`);
      return;
    }

    setSaving(true);
    setError('');
    try {
      let currentUpdatedAt = report.updated_at ?? null;
      const wasPublished = Boolean(report.is_published);
      let currentlyPublished = wasPublished;

      // Published reports require an explicit unpublish step before changing academic identity
      if (wasPublished) {
        const unpubRes = await fetch(`/api/progress-reports/${report.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            is_published: false,
            expected_updated_at: currentUpdatedAt,
          }),
        });
        const unpubJson = await unpubRes.json().catch(() => ({}));
        if (!unpubRes.ok) {
          throw new Error(unpubJson.error || 'Could not unlock published report before moving.');
        }
        currentUpdatedAt = unpubJson.data?.updated_at ?? currentUpdatedAt;
        currentlyPublished = false;
      }

      const patchRes = await fetch(`/api/progress-reports/${report.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          course_name: courseName.trim(),
          report_term: targetTerm.trim(),
          report_period: targetPeriod.trim(),
          move_session: sessionChanged,
          overwrite_target_draft: overwriteDraft,
          allow_backfill: true,
          expected_updated_at: currentUpdatedAt,
        }),
      });
      const patchJson = await patchRes.json().catch(() => ({}));
      if (!patchRes.ok) {
        if (patchJson.code === 'TARGET_SESSION_HAS_DRAFT') {
          setNeedsDraftOverwriteConfirm(true);
          setError(patchJson.error || 'A draft report already exists in that term.');
          return;
        }
        throw new Error(patchJson.error || 'Failed to reassign report term.');
      }

      currentUpdatedAt = patchJson.data?.updated_at ?? currentUpdatedAt;

      if (wasPublished && keepPublished) {
        const repubRes = await fetch(`/api/progress-reports/${report.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            is_published: true,
            expected_updated_at: currentUpdatedAt,
          }),
        });
        const repubJson = await repubRes.json().catch(() => ({}));
        if (repubRes.ok) {
          currentUpdatedAt = repubJson.data?.updated_at ?? currentUpdatedAt;
          currentlyPublished = true;
        }
      }

      onMoved({
        id: report.id,
        course_name: courseName.trim(),
        report_term: targetTerm.trim(),
        report_period: targetPeriod.trim(),
        is_published: currentlyPublished,
        updated_at: currentUpdatedAt,
        sessionChanged,
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to update report term.');
    } finally {
      setSaving(false);
    }
  };

  const allYears = targetPeriod && !yearOptions.includes(targetPeriod)
    ? [targetPeriod, ...yearOptions]
    : yearOptions;

  return (
    <BodyPortal>
      <div
        className="fixed inset-0 z-[300] flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4 print:hidden"
        onClick={() => { if (!saving) onClose(); }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="move-report-term-title"
          className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-border bg-card shadow-2xl sm:rounded-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-widest text-primary">
                Move Term or Rename Course
              </p>
              <h3 id="move-report-term-title" className="mt-0.5 truncate text-base font-black text-foreground">
                {studentName || report.student_name || 'Student Report'}
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Currently filed under{' '}
                <strong className="text-foreground">
                  {report.report_term || 'Unset term'}
                  {report.report_period ? ` · ${report.report_period}` : ''}
                </strong>
                {report.is_published ? ' (Published)' : ' (Draft)'}
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              aria-label="Close modal"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <XMarkIcon className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {/* 1-tap Quick Target Presets */}
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                <ClockIcon className="h-3.5 w-3.5 text-primary" />
                Quick select target term
              </p>
              <div className="flex flex-wrap gap-1.5">
                {quickSessions.map((item) => {
                  const isStored = sessionsMatch(storedSession, {
                    term: item.termLabel,
                    period: item.periodLabel,
                  });
                  const isSelected = sessionsMatch(nextSession, {
                    term: item.termLabel,
                    period: item.periodLabel,
                  });
                  return (
                    <button
                      key={`${item.periodLabel}-${item.termLabel}`}
                      type="button"
                      onClick={() => applyQuickSession(item.termLabel, item.periodLabel)}
                      className={`min-h-10 rounded-xl border px-3 py-1.5 text-left text-xs font-bold transition-all ${
                        isSelected
                          ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                          : item.isPrevious
                            ? 'border-amber-500/40 bg-amber-500/10 text-amber-900 hover:bg-amber-500/20 dark:text-amber-200'
                            : 'border-border bg-background text-foreground hover:bg-muted'
                      }`}
                    >
                      <span className="block font-black">
                        {item.isPrevious
                          ? `← Previous: ${item.termLabel}`
                          : item.isLive
                            ? `Current: ${item.termLabel}`
                            : item.termLabel}
                      </span>
                      <span className="block text-[10px] opacity-80">
                        {item.periodLabel}
                        {isStored ? ' · current file' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Structured Term + Academic Year Dropdowns */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                  Target Term
                </label>
                <select
                  value={targetTerm}
                  onChange={(e) => handlePickTerm(e.target.value)}
                  aria-label="Target Term"
                  className="min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-bold text-foreground focus:border-primary focus:outline-none"
                >
                  {targetTerm && !(ACADEMIC_TERM_OPTIONS as readonly string[]).includes(targetTerm) ? (
                    <option value={targetTerm}>{targetTerm}</option>
                  ) : null}
                  {ACADEMIC_TERM_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                      {t === live.termLabel && targetPeriod === live.periodLabel ? ' (Live)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                  Academic Year
                </label>
                <select
                  value={targetPeriod}
                  onChange={(e) => {
                    setTargetPeriod(e.target.value);
                    setAutoYearHint('');
                    setNeedsDraftOverwriteConfirm(false);
                    setError('');
                  }}
                  aria-label="Target Academic Year"
                  className="min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-bold text-foreground focus:border-primary focus:outline-none"
                >
                  {allYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                      {y === live.periodLabel ? ' (Current year)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {autoYearHint ? (
              <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-xs font-semibold text-sky-900 dark:text-sky-200">
                {autoYearHint}
              </div>
            ) : null}

            {sessionChanged && isFutureTarget ? (
              <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  {targetTerm} · {targetPeriod} has not started yet. Pick an earlier academic year above to move an old term&apos;s result.
                </span>
              </div>
            ) : null}

            <div>
              <label className="mb-1.5 block text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                Course Title on Report
              </label>
              <input
                type="text"
                value={courseName}
                onChange={(e) => setCourseName(e.target.value)}
                aria-label="Course Title on Report"
                placeholder="e.g. Creative Coding with Scratch"
                className="min-h-11 w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm text-foreground placeholder-muted-foreground focus:border-primary focus:outline-none"
              />
            </div>

            {sessionChanged ? (
              <div className="rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-2.5 text-xs text-foreground">
                This moves the exact saved report from{' '}
                <strong>
                  {report.report_term} · {report.report_period}
                </strong>{' '}
                into{' '}
                <strong>
                  {targetTerm} · {targetPeriod}
                </strong>{' '}
                so no duplicate is left behind in the wrong term.
              </div>
            ) : null}

            {report.is_published ? (
              <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 text-xs">
                <input
                  type="checkbox"
                  checked={keepPublished}
                  onChange={(e) => setKeepPublished(e.target.checked)}
                  className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                />
                <span className="font-semibold text-foreground">
                  Keep report published after moving to the selected term
                </span>
              </label>
            ) : null}

            {error ? (
              <div className="space-y-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-3 text-xs font-semibold text-rose-800 dark:text-rose-200">
                <p>{error}</p>
                {needsDraftOverwriteConfirm ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void submitMove(true)}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-amber-700 px-3.5 py-2 text-xs font-black text-white hover:bg-amber-800 disabled:opacity-50"
                  >
                    <CheckIcon className="h-4 w-4" />
                    Replace Target Draft &amp; Move Report Here
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex items-center gap-2.5 border-t border-border bg-muted/10 px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="min-h-11 flex-1 rounded-xl border border-border bg-background px-4 py-2.5 text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || !courseName.trim() || (!sessionChanged && !courseChanged) || (sessionChanged && isFutureTarget)}
              onClick={() => void submitMove(false)}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-black text-primary-foreground shadow-sm hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? (
                <>
                  <ArrowPathIcon className="h-4 w-4 animate-spin" />
                  Moving…
                </>
              ) : sessionChanged ? (
                `Move to ${targetTerm} · ${targetPeriod}`
              ) : (
                'Save Course Title'
              )}
            </button>
          </div>
        </div>
      </div>
    </BodyPortal>
  );
}
