'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AcademicCapIcon,
  CheckCircleIcon,
  ClipboardDocumentCheckIcon,
  PlusIcon,
  TrashIcon,
  UserPlusIcon,
  XMarkIcon,
} from '@/lib/icons';
import { SINGLE_GRADES } from '@/lib/classes/naming';

interface NewSessionQuickStartBannerProps {
  visible: boolean;
  classId: string;
  currentSessionLabel: string;
  defaultGradeLabel: string;
  confirmedCount: number;
  unconfirmedCount: number;
  saving: boolean;
  onConfirmKeepGrade: () => void;
  onPromoteAndConfirm: () => void;
  onStartAfreshClearReturning: () => void;
  onOpenReviewModal: () => void;
  onQuickAddNames: (rawNames: string, targetGrade: string) => Promise<void> | void;
  onOpenAddFromSchool: () => void;
  onOpenRegisterNew: () => void;
  confirmNoticeSummary: string | null;
  canUndoGradeChange: boolean;
  onUndoGradeChange: () => void;
  onDismissNotice: () => void;
  externalOpenSignal?: number;
}

type OnboardTab = 'returning' | 'paste' | 'directory';

export function NewSessionQuickStartBanner({
  visible,
  classId,
  currentSessionLabel,
  defaultGradeLabel,
  confirmedCount,
  unconfirmedCount,
  saving,
  onConfirmKeepGrade,
  onPromoteAndConfirm,
  onStartAfreshClearReturning,
  onOpenReviewModal,
  onQuickAddNames,
  onOpenAddFromSchool,
  onOpenRegisterNew,
  confirmNoticeSummary,
  canUndoGradeChange,
  onUndoGradeChange,
  onDismissNotice,
  externalOpenSignal = 0,
}: NewSessionQuickStartBannerProps) {
  const storageKey = `rillcod:class-onboard-hidden:${classId}:${currentSessionLabel}`;
  const isEmptyNewClass = confirmedCount === 0 && unconfirmedCount === 0;
  const isActiveSettledClass = confirmedCount > 0 && unconfirmedCount === 0;

  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  });
  // Settled classes stay compact by default unless teacher clicks "+ Quick Onboard"
  const [expandedForSettled, setExpandedForSettled] = useState(false);
  const [activeTab, setActiveTab] = useState<OnboardTab>(() =>
    unconfirmedCount > 0 ? 'returning' : 'paste',
  );
  const [pasteText, setPasteText] = useState('');
  const [selectedGrade, setSelectedGrade] = useState(defaultGradeLabel || '');

  // Keep grade synced when class metadata loads
  useEffect(() => {
    if (!selectedGrade && defaultGradeLabel) setSelectedGrade(defaultGradeLabel);
  }, [defaultGradeLabel, selectedGrade]);

  // Adapt default tab when returning count changes (e.g. after confirming all returning)
  useEffect(() => {
    if (unconfirmedCount === 0 && activeTab === 'returning') {
      setActiveTab('paste');
    } else if (unconfirmedCount > 0 && isEmptyNewClass) {
      setActiveTab('returning');
    }
  }, [unconfirmedCount, activeTab, isEmptyNewClass]);

  // Reopen when header badge is tapped
  useEffect(() => {
    if (externalOpenSignal > 0) {
      setDismissed(false);
      setExpandedForSettled(true);
      if (unconfirmedCount > 0) setActiveTab('returning');
      try {
        window.sessionStorage.removeItem(storageKey);
      } catch {
        // ignore storage errors
      }
    }
  }, [externalOpenSignal, unconfirmedCount, storageKey]);

  const parsedNameCount = useMemo(() => {
    return pasteText
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2).length;
  }, [pasteText]);

  const handleHide = () => {
    setDismissed(true);
    setExpandedForSettled(false);
    try {
      window.sessionStorage.setItem(storageKey, '1');
    } catch {
      // ignore storage errors
    }
  };

  const handleReopen = (tab?: OnboardTab) => {
    setDismissed(false);
    setExpandedForSettled(true);
    if (tab) setActiveTab(tab);
    try {
      window.sessionStorage.removeItem(storageKey);
    } catch {
      // ignore storage errors
    }
  };

  const handleQuickPasteSubmit = async () => {
    const trimmed = pasteText.trim();
    if (!trimmed || saving) return;
    await onQuickAddNames(trimmed, selectedGrade);
    setPasteText('');
  };

  const showFullCard = visible && (
    (unconfirmedCount > 0 && !dismissed)
    || (isEmptyNewClass && !dismissed)
    || (isActiveSettledClass && expandedForSettled)
  );

  return (
    <>
      {/* Compact adaptive strip when hidden OR when class is already settled */}
      {visible && !showFullCard && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs ${
            unconfirmedCount > 0
              ? 'border-amber-500/35 bg-amber-500/[0.06]'
              : 'border-border bg-muted/20'
          }`}
        >
          <span className={unconfirmedCount > 0 ? 'font-bold text-amber-900 dark:text-amber-200' : 'font-semibold text-muted-foreground'}>
            {unconfirmedCount > 0
              ? `${unconfirmedCount} returning student${unconfirmedCount === 1 ? '' : 's'} waiting for ${currentSessionLabel} setup`
              : `${confirmedCount} student${confirmedCount === 1 ? '' : 's'} active for ${currentSessionLabel} — need to onboard more?`}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {unconfirmedCount > 0 && (
              <button
                type="button"
                onClick={() => handleReopen('returning')}
                className="rounded-lg bg-amber-800 hover:bg-amber-900 px-2.5 py-1 text-[11px] font-black text-white transition-colors"
              >
                Open Setup Guide
              </button>
            )}
            <button
              type="button"
              onClick={() => handleReopen('paste')}
              className="inline-flex items-center gap-1 rounded-lg border border-primary/35 bg-primary/10 px-2.5 py-1 text-[11px] font-black text-primary hover:bg-primary/15 transition-colors"
            >
              <PlusIcon className="h-3.5 w-3.5" />
              <span>Quick Onboard / Paste Names</span>
            </button>
          </div>
        </div>
      )}

      {/* Focused, Adaptive Onboarding & New Session Hub */}
      {showFullCard && (
        <div
          id="new-session-assistant"
          className={`rounded-2xl border-2 bg-card p-4 sm:p-5 space-y-4 shadow-sm ${
            unconfirmedCount > 0 ? 'border-amber-500/35' : 'border-primary/25'
          }`}
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider ${
                    unconfirmedCount > 0
                      ? 'bg-amber-500/15 text-amber-900 dark:text-amber-200'
                      : 'bg-primary/10 text-primary'
                  }`}
                >
                  {unconfirmedCount > 0 ? `New Session Setup · ${currentSessionLabel}` : `Student Onboarding · ${currentSessionLabel}`}
                </span>
                {confirmedCount > 0 && (
                  <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                    {confirmedCount} confirmed
                  </span>
                )}
              </div>
              <h4 className="text-sm sm:text-base font-black text-foreground mt-1.5">
                {unconfirmedCount > 0
                  ? `${unconfirmedCount} returning student${unconfirmedCount === 1 ? '' : 's'} waiting — confirm them or add new students`
                  : isEmptyNewClass
                    ? 'Build your class list in seconds'
                    : 'Onboard new students into this class'}
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Existing school students are matched automatically (no duplicates). Brand-new students get instant logins.
              </p>
            </div>
            <button
              type="button"
              onClick={handleHide}
              aria-label="Hide onboarding assistant"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-bold text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              <XMarkIcon className="h-3.5 w-3.5" />
              <span>Close</span>
            </button>
          </div>

          {/* Adaptive Mode Switcher — keeps teacher focused on ONE task at a time */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-border pb-3">
            {unconfirmedCount > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('returning')}
                aria-pressed={activeTab === 'returning'}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-black transition-colors touch-manipulation ${
                  activeTab === 'returning'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'border border-border bg-background text-muted-foreground hover:text-foreground'
                }`}
              >
                <CheckCircleIcon className="h-3.5 w-3.5 shrink-0" />
                <span>Returning ({unconfirmedCount})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('paste')}
              aria-pressed={activeTab === 'paste'}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-black transition-colors touch-manipulation ${
                activeTab === 'paste'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'border border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              <PlusIcon className="h-3.5 w-3.5 shrink-0" />
              <span>Type / Paste Names</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('directory')}
              aria-pressed={activeTab === 'directory'}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-black transition-colors touch-manipulation ${
                activeTab === 'directory'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'border border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              <UserPlusIcon className="h-3.5 w-3.5 shrink-0" />
              <span>School Directory / Full Form</span>
            </button>
          </div>

          {/* TAB 1: Returning Students (3 clear choices) */}
          {activeTab === 'returning' && unconfirmedCount > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.05] p-3.5 flex flex-col justify-between gap-3">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                    Fastest
                  </p>
                  <p className="text-xs font-black text-foreground mt-0.5">
                    Same students are returning
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Confirm all {unconfirmedCount} into {currentSessionLabel} in one tap so they are ready everywhere.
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

              <div className="rounded-xl border border-border bg-background p-3.5 flex flex-col justify-between gap-3">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-wider text-primary">
                    Custom
                  </p>
                  <p className="text-xs font-black text-foreground mt-0.5">
                    Pick who returned / edit grades
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Tick returning students, change individual grades, and untick anyone who left.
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

              <div className="rounded-xl border border-border bg-background p-3.5 flex flex-col justify-between gap-3">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-wider text-rose-700 dark:text-rose-300">
                    Clean Slate
                  </p>
                  <p className="text-xs font-black text-foreground mt-0.5">
                    Start afresh with new students
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Clear returning students from this class (past reports stay safe), then paste or pick your new list.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={onStartAfreshClearReturning}
                  className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-black text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 transition-colors disabled:opacity-50 touch-manipulation"
                >
                  <TrashIcon className="h-4 w-4 shrink-0" />
                  <span>Clear Returning &amp; Start Afresh</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: Type / Paste Names — fastest way to onboard 1 or 50 students from a register or WhatsApp */}
          {activeTab === 'paste' && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label
                  htmlFor={`quick-paste-${classId}`}
                  className="block text-xs font-bold text-foreground"
                >
                  Type or paste student names (one per line, or separated by commas)
                </label>
                <textarea
                  id={`quick-paste-${classId}`}
                  rows={3}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={'e.g.\nChidi Okafor\nAmina Bello\nDavid Adeyemi'}
                  className="w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/70 outline-none focus:border-primary resize-y"
                />
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Grade for new students"
                    value={selectedGrade}
                    onChange={(e) => setSelectedGrade(e.target.value)}
                    className="min-h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground outline-none focus:border-primary"
                  >
                    <option value="">
                      Grade: Auto ({defaultGradeLabel || 'Class default'})
                    </option>
                    {SINGLE_GRADES.map((g) => (
                      <option key={`onboard-g-${g}`} value={g}>
                        Grade: {g}
                      </option>
                    ))}
                  </select>
                  {parsedNameCount > 0 && (
                    <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-black text-emerald-700 dark:text-emerald-300">
                      {parsedNameCount} {parsedNameCount === 1 ? 'name' : 'names'} ready
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={saving || parsedNameCount === 0}
                  onClick={() => void handleQuickPasteSubmit()}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-5 py-2 text-xs font-black text-white shadow-sm transition-colors disabled:opacity-45 touch-manipulation"
                >
                  <PlusIcon className="h-4 w-4 shrink-0" />
                  <span>
                    {saving
                      ? 'Adding Students…'
                      : parsedNameCount > 0
                        ? `Add ${parsedNameCount} ${parsedNameCount === 1 ? 'Student' : 'Students'} to Class`
                        : 'Add to Class'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: School Directory or Full Registration Form */}
          {activeTab === 'directory' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={onOpenAddFromSchool}
                className="flex items-start gap-3 rounded-xl border border-primary/35 bg-primary/5 p-3.5 text-left hover:bg-primary/10 transition-colors touch-manipulation"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                  <UserPlusIcon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-black text-foreground">Pull Existing Students from School</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Pick students already registered in your school and move or assign them to this class.
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={onOpenRegisterNew}
                className="flex items-start gap-3 rounded-xl border border-border bg-background p-3.5 text-left hover:border-primary/40 hover:bg-muted/30 transition-colors touch-manipulation"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
                  <PlusIcon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-black text-foreground">Full Student Registration Form</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Register a new student with full details including parent name, phone number, and email.
                  </p>
                </div>
              </button>
            </div>
          )}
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
