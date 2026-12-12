'use client';

import {
  AcademicCapIcon,
  CheckCircleIcon,
  ClipboardDocumentCheckIcon,
  TrashIcon,
  UserPlusIcon,
  XMarkIcon,
} from '@/lib/icons';

interface NewSessionQuickStartBannerProps {
  visible: boolean;
  dismissed: boolean;
  onDismissBanner: () => void;
  onReopenBanner: () => void;
  currentSessionLabel: string;
  confirmedCount: number;
  unconfirmedCount: number;
  saving: boolean;
  onConfirmKeepGrade: () => void;
  onPromoteAndConfirm: () => void;
  onStartAfreshClearReturning: () => void;
  onOpenReviewModal: () => void;
  onOpenAddFromSchool: () => void;
  onOpenRegisterNew: () => void;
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
  confirmedCount,
  unconfirmedCount,
  saving,
  onConfirmKeepGrade,
  onPromoteAndConfirm,
  onStartAfreshClearReturning,
  onOpenReviewModal,
  onOpenAddFromSchool,
  onOpenRegisterNew,
  confirmNoticeSummary,
  canUndoGradeChange,
  onUndoGradeChange,
  onDismissNotice,
}: NewSessionQuickStartBannerProps) {
  const isEmptyNewClass = confirmedCount === 0 && unconfirmedCount === 0;

  return (
    <>
      {/* Compact reopen strip when dismissed */}
      {visible && unconfirmedCount > 0 && dismissed && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3.5 py-2 text-xs">
          <span className="font-bold text-amber-900 dark:text-amber-200">
            {unconfirmedCount} returning student{unconfirmedCount === 1 ? '' : 's'} waiting for {currentSessionLabel} setup
          </span>
          <button
            type="button"
            onClick={onReopenBanner}
            className="shrink-0 rounded-lg border border-amber-600/35 bg-card px-2.5 py-1 text-[11px] font-black text-foreground hover:bg-muted transition-colors"
          >
            Open Setup Guide
          </button>
        </div>
      )}

      {/* Case A: Returning students from last session — clean 3-choice guided assistant */}
      {visible && unconfirmedCount > 0 && !dismissed && (
        <div
          id="new-session-assistant"
          className="rounded-2xl border-2 border-amber-500/35 bg-card p-4 sm:p-5 space-y-4 shadow-sm"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span className="inline-flex items-center rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-amber-900 dark:text-amber-200">
                New Session Setup · {currentSessionLabel}
              </span>
              <h4 className="text-sm sm:text-base font-black text-foreground mt-1.5">
                {unconfirmedCount} student{unconfirmedCount === 1 ? '' : 's'} from last session — choose what to do
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Pick one option below. Past term reports and scores are always kept safe.
              </p>
            </div>
            <button
              type="button"
              onClick={onDismissBanner}
              aria-label="Hide new session setup guide"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-bold text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              <XMarkIcon className="h-3.5 w-3.5" />
              <span>Hide</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Choice 1: Keep or Promote All */}
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.05] p-3.5 flex flex-col justify-between gap-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                  Option 1 · Fastest
                </p>
                <p className="text-xs font-black text-foreground mt-0.5">
                  Same students are returning
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Bring all {unconfirmedCount} into {currentSessionLabel} right now so they show in attendance, CBT &amp; Result Builder.
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={onConfirmKeepGrade}
                  className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3 py-2 text-xs font-black text-white shadow-sm transition-colors disabled:opacity-50 touch-manipulation"
                >
                  <CheckCircleIcon className="h-4 w-4 shrink-0" />
                  <span>{saving ? 'Working…' : `Confirm All ${unconfirmedCount} (Keep Grade)`}</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={onPromoteAndConfirm}
                  className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 px-3 py-1.5 text-[11px] font-black text-white transition-colors disabled:opacity-50 touch-manipulation"
                >
                  <AcademicCapIcon className="h-3.5 w-3.5 shrink-0" />
                  <span>{saving ? 'Working…' : 'Promote +1 Grade & Confirm All'}</span>
                </button>
              </div>
            </div>

            {/* Choice 2: Pick individually */}
            <div className="rounded-xl border border-border bg-background p-3.5 flex flex-col justify-between gap-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-primary">
                  Option 2 · Custom
                </p>
                <p className="text-xs font-black text-foreground mt-0.5">
                  Some left or changed grades
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Tick only the students who returned, adjust individual grades, and untick anyone who left.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={onOpenReviewModal}
                className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-primary/35 bg-primary/10 px-3 py-2 text-xs font-black text-primary hover:bg-primary/15 transition-colors disabled:opacity-50 touch-manipulation"
              >
                <ClipboardDocumentCheckIcon className="h-4 w-4 shrink-0" />
                <span>Open Student Checklist</span>
              </button>
            </div>

            {/* Choice 3: Start Afresh */}
            <div className="rounded-xl border border-border bg-background p-3.5 flex flex-col justify-between gap-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-rose-700 dark:text-rose-300">
                  Option 3 · Clean Slate
                </p>
                <p className="text-xs font-black text-foreground mt-0.5">
                  Start afresh with new students
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Clear last session&apos;s returning list from this class, or pull new students from the school directory.
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={onStartAfreshClearReturning}
                  className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-black text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 transition-colors disabled:opacity-50 touch-manipulation"
                >
                  <TrashIcon className="h-4 w-4 shrink-0" />
                  <span>Clear Returning &amp; Start Afresh</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenAddFromSchool}
                  className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-[11px] font-bold text-foreground hover:bg-muted transition-colors touch-manipulation"
                >
                  <UserPlusIcon className="h-3.5 w-3.5 shrink-0 text-primary" />
                  <span>+ Add Students from School</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Case B: Brand-new empty class — simple welcome card for new teachers */}
      {visible && isEmptyNewClass && !dismissed && (
        <div className="rounded-2xl border border-primary/30 bg-primary/[0.04] p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-primary">
                Quick Start · {currentSessionLabel}
              </p>
              <h4 className="text-sm font-black text-foreground mt-0.5">
                No students in this class yet — add your class list
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Pull existing students from your school or register new students. You can also type a name in the search box below and press Enter.
              </p>
            </div>
            <button
              type="button"
              onClick={onDismissBanner}
              aria-label="Hide quick start card"
              className="rounded-lg px-2 py-1 text-[11px] font-bold text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              Hide
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenAddFromSchool}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-black text-primary-foreground shadow-sm hover:opacity-95 transition-opacity touch-manipulation"
            >
              <UserPlusIcon className="h-4 w-4 shrink-0" />
              <span>Pull Existing Students from School</span>
            </button>
            <button
              type="button"
              onClick={onOpenRegisterNew}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2 text-xs font-bold text-foreground hover:bg-muted transition-colors touch-manipulation"
            >
              <span>+ Register Brand-New Student</span>
            </button>
          </div>
        </div>
      )}

      {/* Confirmation / Undo feedback bar */}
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
