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

export type BatchMovedReportResult = {
  movedCount: number;
  skippedCount: number;
  report_term: string;
  report_period: string;
  firstError?: string;
};

type Props = {
  open: boolean;
  report: MovableReportSummary | null;
  batchReports?: MovableReportSummary[];
  studentName?: string | null;
  onClose: () => void;
  onMoved?: (result: MovedReportResult) => void;
  onBatchMoved?: (result: BatchMovedReportResult) => void;
};

export function MoveReportTermModal({
  open,
  report,
  batchReports,
  studentName,
  onClose,
  onMoved,
  onBatchMoved,
}: Props) {
  useOverlayScrollLock(open);

  const isBatch = Boolean(batchReports && batchReports.length > 0);
  const seedReport = isBatch ? batchReports![0] ?? null : report;

  const live = useMemo(() => liveAcademicSession(), []);
  const quickSessions = useMemo(() => recentSelectableSessions(new Date(), 5), []);
  const yearOptions = useMemo(() => academicYearOptions(), []);

  const [courseName, setCourseName] = useState('');
  const [targetTerm, setTargetTerm] = useState('');
  const [targetPeriod, setTargetPeriod] = useState('');
  const [keepPublished, setKeepPublished] = useState(true);
  const [autoYearHint, setAutoYearHint] = useState('');
  const [saving, setSaving] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState('');
  const [needsDraftOverwriteConfirm, setNeedsDraftOverwriteConfirm] = useState(false);

  useEffect(() => {
    if (!open || !seedReport) return;
    setCourseName(seedReport.course_name ?? '');
    setTargetTerm(seedReport.report_term || live.termLabel);
    setTargetPeriod(seedReport.report_period || live.periodLabel);
    const anyPublished = isBatch
      ? Boolean(batchReports?.some((r) => r.is_published))
      : Boolean(seedReport.is_published);
    setKeepPublished(anyPublished);
    setAutoYearHint('');
    setBatchProgress(null);
    setError('');
    setNeedsDraftOverwriteConfirm(false);
  }, [open, isBatch, batchReports, seedReport, live.termLabel, live.periodLabel]);

  if (!open || !seedReport) return null;

  const storedSession = {
    term: seedReport.report_term ?? '',
    period: seedReport.report_period ?? '',
  };
  const nextSession = {
    term: targetTerm.trim(),
    period: targetPeriod.trim(),
  };
  const sessionChanged = !sessionsMatch(storedSession, nextSession);
  const courseChanged = !isBatch && courseName.trim() !== String(seedReport.course_name ?? '').trim();
  const isFutureTarget = Boolean(
    nextSession.term && nextSession.period && isFutureAcademicSession(nextSession.term, nextSession.period),
  );
  const anyPublishedInScope = isBatch
    ? Boolean(batchReports?.some((r) => r.is_published))
    : Boolean(seedReport.is_published);

  const handlePickTerm = (nextTermValue: string) => {
    setTargetTerm(nextTermValue);
    setNeedsDraftOverwriteConfirm(false);
    setError('');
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

  const moveOneReport = async (
    item: MovableReportSummary,
    opts: { overwriteDraft: boolean; overrideCourseName?: string },
  ): Promise<
    | { ok: true; result: MovedReportResult }
    | { ok: false; code?: string; error: string }
  > => {
    let currentUpdatedAt = item.updated_at ?? null;
    const wasPublished = Boolean(item.is_published);
    let currentlyPublished = wasPublished;
    const itemSessionChanged = !sessionsMatch(
      { term: item.report_term ?? '', period: item.report_period ?? '' },
      nextSession,
    );

    if (wasPublished) {
      const unpubRes = await fetch(`/api/progress-reports/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          is_published: false,
          expected_updated_at: currentUpdatedAt,
        }),
      });
      const unpubJson = await unpubRes.json().catch(() => ({}));
      if (!unpubRes.ok) {
        return {
          ok: false,
          code: unpubJson.code,
          error: unpubJson.error || 'Could not unlock published report before moving.',
        };
      }
      currentUpdatedAt = unpubJson.data?.updated_at ?? currentUpdatedAt;
      currentlyPublished = false;
    }

    const effectiveCourseName = (opts.overrideCourseName ?? item.course_name ?? '').trim();
    const patchRes = await fetch(`/api/progress-reports/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(effectiveCourseName ? { course_name: effectiveCourseName } : {}),
        report_term: targetTerm.trim(),
        report_period: targetPeriod.trim(),
        move_session: itemSessionChanged,
        overwrite_target_draft: opts.overwriteDraft,
        allow_backfill: true,
        expected_updated_at: currentUpdatedAt,
      }),
    });
    const patchJson = await patchRes.json().catch(() => ({}));
    if (!patchRes.ok) {
      return {
        ok: false,
        code: patchJson.code,
        error: patchJson.error || 'Failed to reassign report term.',
      };
    }

    currentUpdatedAt = patchJson.data?.updated_at ?? currentUpdatedAt;

    if (wasPublished && keepPublished) {
      const repubRes = await fetch(`/api/progress-reports/${item.id}`, {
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

    return {
      ok: true,
      result: {
        id: item.id,
        course_name: effectiveCourseName || String(item.course_name ?? ''),
        report_term: targetTerm.trim(),
        report_period: targetPeriod.trim(),
        is_published: currentlyPublished,
        updated_at: currentUpdatedAt,
        sessionChanged: itemSessionChanged,
      },
    };
  };

  const submitMove = async (overwriteDraft = false) => {
    if (!isBatch && !courseName.trim()) {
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
      if (isBatch && batchReports) {
        let movedCount = 0;
        let skippedCount = 0;
        let firstError = '';
        let hitDraftConflict = false;
        setBatchProgress({ done: 0, total: batchReports.length });
        for (let i = 0; i < batchReports.length; i += 1) {
          const item = batchReports[i];
          const res = await moveOneReport(item, { overwriteDraft });
          if (res.ok) {
            movedCount += 1;
          } else {
            skippedCount += 1;
            if (res.code === 'TARGET_SESSION_HAS_DRAFT') hitDraftConflict = true;
            if (!firstError) {
              firstError = `${item.student_name || 'Student'}: ${res.error}`;
            }
          }
          setBatchProgress({ done: i + 1, total: batchReports.length });
        }
        setBatchProgress(null);
        if (movedCount === 0 && firstError) {
          if (hitDraftConflict) setNeedsDraftOverwriteConfirm(true);
          setError(firstError);
          return;
        }
        onBatchMoved?.({
          movedCount,
          skippedCount,
          report_term: targetTerm.trim(),
          report_period: targetPeriod.trim(),
          firstError: firstError || undefined,
        });
        return;
      }

      const single = await moveOneReport(seedReport, {
        overwriteDraft,
        overrideCourseName: courseName.trim(),
      });
      if (!single.ok) {
        if (single.code === 'TARGET_SESSION_HAS_DRAFT') {
          setNeedsDraftOverwriteConfirm(true);
        }
        setError(single.error);
        return;
      }
      onMoved?.(single.result);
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
                {isBatch ? 'Bulk Move Selected Reports' : 'Move Term or Rename Course'}
              </p>
              <h3 id="move-report-term-title" className="mt-0.5 truncate text-base font-black text-foreground">
                {isBatch
                  ? `${batchReports!.length} Selected Student Report${batchReports!.length === 1 ? '' : 's'}`
                  : (studentName || seedReport.student_name || 'Student Report')}
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Currently filed under{' '}
                <strong className="text-foreground">
                  {seedReport.report_term || 'Unset term'}
                  {seedReport.report_period ? ` · ${seedReport.report_period}` : ''}
                </strong>
                {!isBatch ? (seedReport.is_published ? ' (Published)' : ' (Draft)') : ''}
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

            {!isBatch ? (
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
            ) : null}

            {sessionChanged ? (
              <div className="rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-2.5 text-xs text-foreground">
                This moves {isBatch ? `all ${batchReports!.length} selected reports` : 'the exact saved report'} from{' '}
                <strong>
                  {seedReport.report_term} · {seedReport.report_period}
                </strong>{' '}
                into{' '}
                <strong>
                  {targetTerm} · {targetPeriod}
                </strong>{' '}
                so no duplicate is left behind in the wrong term.
              </div>
            ) : null}

            {anyPublishedInScope ? (
              <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 text-xs">
                <input
                  type="checkbox"
                  checked={keepPublished}
                  onChange={(e) => setKeepPublished(e.target.checked)}
                  className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                />
                <span className="font-semibold text-foreground">
                  Keep published report{isBatch ? 's' : ''} live after moving to the selected term
                </span>
              </label>
            ) : null}

            {batchProgress ? (
              <div className="space-y-1.5 rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-2.5 text-xs">
                <div className="flex items-center justify-between font-black text-primary">
                  <span>Moving reports…</span>
                  <span>{batchProgress.done}/{batchProgress.total}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary transition-all"
                    style={{ width: `${(batchProgress.done / Math.max(1, batchProgress.total)) * 100}%` }}
                  />
                </div>
              </div>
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
                    Replace Target Draft{isBatch ? 's' : ''} &amp; Move Here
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
              disabled={saving || (!isBatch && !courseName.trim()) || (!sessionChanged && !courseChanged) || (sessionChanged && isFutureTarget)}
              onClick={() => void submitMove(false)}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-black text-primary-foreground shadow-sm hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? (
                <>
                  <ArrowPathIcon className="h-4 w-4 animate-spin" />
                  Moving…
                </>
              ) : sessionChanged ? (
                `Move${isBatch ? ` (${batchReports!.length})` : ''} to ${targetTerm} · ${targetPeriod}`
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
