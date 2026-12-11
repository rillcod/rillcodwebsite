'use client';

import { AcademicCapIcon, CheckCircleIcon, TrashIcon, XMarkIcon } from '@/lib/icons';

interface NewSessionQuickStartBannerProps {
  visible: boolean;
  dismissed: boolean;
  onDismissBanner: () => void;
  onReopenBanner: () => void;
  currentSessionLabel: string;
  unconfirmedCount: number;
  saving: boolean;
  onConfirmKeepGrade: () => void;
  onPromoteAndConfirm: () => void;
  onStartAfreshClearReturning: () => void;
  onOpenReviewModal: () => void;
  onOpenAddFromSchool: () => void;
  confirmNoticeSummary: string | null;
  canUndoGradeChange: boolean;
  onUndoGradeChange: () => void;
  onDismissNotice: () => void;
}

export function NewSessionQuickStartBanner({
  visible,
  dismissed,
  onDismissBanner,
  onReopenBanner,
  currentSessionLabel,
  unconfirmedCount,
  saving,
  onConfirmKeepGrade,
  onPromoteAndConfirm,
  onStartAfreshClearReturning,
  onOpenReviewModal,
  onOpenAddFromSchool,
  confirmNoticeSummary,
  canUndoGradeChange,
  onUndoGradeChange,
  onDismissNotice,
}: NewSessionQuickStartBannerProps) {
  return (
    <>
      {visible && unconfirmedCount > 0 && dismissed && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3.5 py-2 text-xs">
          <span className="font-bold text-amber-900 dark:text-amber-200">
            {unconfirmedCount} returning student{unconfirmedCount === 1 ? '' : 's'} from last session still waiting
          </span>
          <button
            type="button"
            onClick={onReopenBanner}
            className="shrink-0 rounded-lg border border-amber-600/35 bg-card px-2.5 py-1 text-[11px] font-black text-foreground hover:bg-muted transition-colors"
          >
            Show Quick Options
          </button>
        </div>
      )}

      {visible && unconfirmedCount > 0 && !dismissed && (
        <div className="rounded-2xl border-2 border-amber-500/40 bg-amber-500/[0.07] p-4 space-y-3 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-amber-800 dark:text-amber-300">
                New Session Setup · {currentSessionLabel}
              </p>
              <h4 className="text-sm font-black text-foreground mt-0.5">
                {unconfirmedCount} returning student{unconfirmedCount === 1 ? '' : 's'} from last session waiting for confirmation
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Confirm them for {currentSessionLabel}, promote them +1 grade, or clear them to start afresh. Past term reports stay safe.
              </p>
            </div>
            <button
              type="button"
              onClick={onDismissBanner}
              aria-label="Close new session quick options"
              title="Hide quick options"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-bold text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              <XMarkIcon className="h-3.5 w-3.5" />
              <span>Close</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={onConfirmKeepGrade}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-black text-white shadow-sm transition-colors disabled:opacity-50 touch-manipulation"
            >
              <CheckCircleIcon className="h-4 w-4 shrink-0" />
              <span>
                {saving
                  ? 'Confirming…'
                  : `Confirm All ${unconfirmedCount} (Keep Grade)`}
              </span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={onPromoteAndConfirm}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 px-4 py-2 text-xs font-black text-white shadow-sm transition-colors disabled:opacity-50 touch-manipulation"
            >
              <AcademicCapIcon className="h-4 w-4 shrink-0" />
              <span>
                {saving
                  ? 'Promoting…'
                  : 'Promote +1 Grade & Confirm All'}
              </span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={onStartAfreshClearReturning}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-black text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 transition-colors disabled:opacity-50 touch-manipulation"
            >
              <TrashIcon className="h-4 w-4 shrink-0" />
              <span>Start Afresh (Clear Returning)</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={onOpenReviewModal}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-bold text-foreground hover:bg-muted transition-colors touch-manipulation"
            >
              Review Individually
            </button>
            <button
              type="button"
              onClick={onOpenAddFromSchool}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-primary/35 bg-primary/10 px-3.5 py-2 text-xs font-bold text-primary hover:bg-primary/15 transition-colors touch-manipulation"
            >
              + Pull New Students
            </button>
          </div>
        </div>
      )}

      {confirmNoticeSummary && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-200">
          <span>✓ {confirmNoticeSummary}</span>
          <div className="flex items-center gap-2">
            {canUndoGradeChange && (
              <button
                type="button"
                disabled={saving}
                onClick={onUndoGradeChange}
                className="rounded-lg border border-emerald-600/40 bg-background px-2.5 py-1 text-[11px] font-black text-foreground hover:bg-muted"
              >
                Undo Grade Change
              </button>
            )}
            <button
              type="button"
              onClick={onDismissNotice}
              className="text-emerald-700 dark:text-emerald-300 underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </>
  );
}
