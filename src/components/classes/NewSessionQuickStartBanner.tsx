'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AcademicCapIcon,
  CheckCircleIcon,
  ClipboardDocumentCheckIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  TrashIcon,
  UserPlusIcon,
  XMarkIcon,
} from '@/lib/icons';
import { SINGLE_GRADES } from '@/lib/classes/naming';

export interface OnboardConfirmNotice {
  summary: string;
  added?: Array<{ fullName: string; mode: string; grade?: string | null; email?: string | null; password?: string | null }>;
  ambiguous?: Array<{
    input: string;
    candidates: Array<{ id: string; full_name: string; grade?: string | null; current_class_name?: string | null }>;
  }>;
  errors?: Array<{ input: string; error: string }>;
}

export interface AdoptableSchoolStudent {
  id: string;
  full_name: string;
  grade?: string | null;
  current_class_name?: string | null;
  class_name?: string | null;
  section_class?: string | null;
  email?: string | null;
}

interface NewSessionQuickStartBannerProps {
  visible: boolean;
  classId: string;
  currentSessionLabel: string;
  defaultGradeLabel: string;
  confirmedCount: number;
  unconfirmedCount: number;
  saving: boolean;
  processingStudent: string | null;
  availableStudents: AdoptableSchoolStudent[];
  onLoadAvailableStudents: () => Promise<void> | void;
  onAdoptStudent: (studentId: string, action: 'promote' | 'retain', targetGrade?: string) => Promise<void> | void;
  onConfirmKeepGrade: () => void;
  onPromoteAndConfirm: () => void;
  onStartAfreshClearReturning: () => void;
  onOpenReviewModal: () => void;
  onQuickAddNames: (rawNames: string, targetGrade: string) => Promise<void> | void;
  onOpenAddFromSchool: () => void;
  onOpenRegisterNew: () => void;
  confirmNotice: OnboardConfirmNotice | null;
  canUndoGradeChange: boolean;
  onUndoGradeChange: () => void;
  canUndoClearReturning?: boolean;
  clearedReturningCount?: number;
  onUndoClearReturning?: () => void;
  onDismissNotice: () => void;
  externalOpenSignal?: number;
}

type OnboardTab = 'returning' | 'paste' | 'adopt';

export function NewSessionQuickStartBanner({
  visible,
  classId,
  currentSessionLabel,
  defaultGradeLabel,
  confirmedCount,
  unconfirmedCount,
  saving,
  processingStudent,
  availableStudents,
  onLoadAvailableStudents,
  onAdoptStudent,
  onConfirmKeepGrade,
  onPromoteAndConfirm,
  onStartAfreshClearReturning,
  onOpenReviewModal,
  onQuickAddNames,
  onOpenAddFromSchool,
  onOpenRegisterNew,
  confirmNotice,
  canUndoGradeChange,
  onUndoGradeChange,
  canUndoClearReturning = false,
  clearedReturningCount = 0,
  onUndoClearReturning,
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
  const [expandedForSettled, setExpandedForSettled] = useState(false);
  const [activeTab, setActiveTab] = useState<OnboardTab>(() =>
    unconfirmedCount > 0 ? 'returning' : 'paste',
  );
  const [pasteText, setPasteText] = useState('');
  const [selectedGrade, setSelectedGrade] = useState(defaultGradeLabel || '');
  const [adoptQuery, setAdoptQuery] = useState('');
  const [adoptGradeMode, setAdoptGradeMode] = useState<'auto' | 'retain' | string>('auto');
  const [requestedSchoolList, setRequestedSchoolList] = useState(false);

  useEffect(() => {
    if (!selectedGrade && defaultGradeLabel) setSelectedGrade(defaultGradeLabel);
  }, [defaultGradeLabel, selectedGrade]);

  useEffect(() => {
    if (unconfirmedCount === 0 && activeTab === 'returning') {
      setActiveTab('paste');
    } else if (unconfirmedCount > 0 && isEmptyNewClass) {
      setActiveTab('returning');
    }
  }, [unconfirmedCount, activeTab, isEmptyNewClass]);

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

  // Auto-load school directory when teacher switches to "Adopt from School"
  useEffect(() => {
    if (activeTab === 'adopt' && availableStudents.length === 0 && !requestedSchoolList) {
      setRequestedSchoolList(true);
      void onLoadAvailableStudents();
    }
  }, [activeTab, availableStudents.length, requestedSchoolList, onLoadAvailableStudents]);

  const parsedNameCount = useMemo(() => {
    return pasteText
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2).length;
  }, [pasteText]);

  const filteredAdoptable = useMemo(() => {
    const q = adoptQuery.trim().toLowerCase();
    const list = q
      ? availableStudents.filter(
          (s) =>
            (s.full_name || '').toLowerCase().includes(q)
            || (s.grade || '').toLowerCase().includes(q)
            || (s.current_class_name || s.class_name || s.section_class || '').toLowerCase().includes(q)
            || (s.email || '').toLowerCase().includes(q),
        )
      : availableStudents;
    return list.slice(0, 12);
  }, [availableStudents, adoptQuery]);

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
              : `${confirmedCount} student${confirmedCount === 1 ? '' : 's'} active for ${currentSessionLabel}`}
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
              <span>Add / Paste Names</span>
            </button>
            <button
              type="button"
              onClick={() => handleReopen('adopt')}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold text-foreground hover:bg-muted transition-colors"
            >
              <UserPlusIcon className="h-3.5 w-3.5 text-primary" />
              <span>Adopt from School</span>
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
                  {unconfirmedCount > 0 ? `New Session Setup · ${currentSessionLabel}` : `Add & Adopt Students · ${currentSessionLabel}`}
                </span>
                {confirmedCount > 0 && (
                  <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                    {confirmedCount} confirmed
                  </span>
                )}
              </div>
              <h4 className="text-sm sm:text-base font-black text-foreground mt-1.5">
                {unconfirmedCount > 0
                  ? `${unconfirmedCount} returning student${unconfirmedCount === 1 ? '' : 's'} waiting — confirm them, adopt, or add new`
                  : isEmptyNewClass
                    ? 'Build your class list in seconds'
                    : 'Add or adopt students into this class'}
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Existing school students are matched &amp; adopted automatically (no duplicate accounts). Brand-new students get instant logins.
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
              <span>Add / Paste Names</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('adopt')}
              aria-pressed={activeTab === 'adopt'}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-black transition-colors touch-manipulation ${
                activeTab === 'adopt'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'border border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              <UserPlusIcon className="h-3.5 w-3.5 shrink-0" />
              <span>Adopt from School</span>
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
                    Clear returning students from this class (past reports stay safe), then paste or adopt your new list.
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

          {/* TAB 2: Type / Paste Names — fastest way to add or auto-adopt 1 to 50 students */}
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
                      ? 'Adding & Matching…'
                      : parsedNameCount > 0
                        ? `Add / Adopt ${parsedNameCount} ${parsedNameCount === 1 ? 'Student' : 'Students'}`
                        : 'Add / Adopt to Class'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: Inline Live School Search & 1-Tap Adopt + Full Registration */}
          {activeTab === 'adopt' && (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    aria-label="Search school students to adopt"
                    value={adoptQuery}
                    onChange={(e) => setAdoptQuery(e.target.value)}
                    placeholder="Search any student in your school by name, grade, or class…"
                    className="min-h-10 w-full rounded-xl border border-border bg-background py-2 pl-9 pr-3 text-xs text-foreground outline-none focus:border-primary"
                  />
                </div>
                <select
                  aria-label="Grade when adopting student"
                  value={adoptGradeMode}
                  onChange={(e) => setAdoptGradeMode(e.target.value)}
                  className="min-h-10 shrink-0 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground outline-none focus:border-primary"
                >
                  <option value="auto">Grade: Auto ({defaultGradeLabel || 'Class grade'})</option>
                  <option value="retain">Grade: Keep Student&apos;s Current</option>
                  {SINGLE_GRADES.map((g) => (
                    <option key={`adopt-g-${g}`} value={g}>Set Grade: {g}</option>
                  ))}
                </select>
              </div>

              {processingStudent === 'loading' ? (
                <p className="py-4 text-center text-xs font-semibold text-muted-foreground">
                  Loading school student directory…
                </p>
              ) : filteredAdoptable.length === 0 ? (
                <div className="rounded-xl border border-border bg-background p-3.5 text-center space-y-2">
                  <p className="text-xs font-semibold text-muted-foreground">
                    {adoptQuery.trim()
                      ? `No matching students found in school directory for "${adoptQuery.trim()}".`
                      : 'All school students are already in this class, or none are unassigned yet.'}
                  </p>
                  {adoptQuery.trim().length >= 2 && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={async () => {
                        await onQuickAddNames(adoptQuery.trim(), selectedGrade);
                        setAdoptQuery('');
                      }}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3.5 py-1.5 text-xs font-black text-white"
                    >
                      <PlusIcon className="h-3.5 w-3.5" />
                      <span>Create &amp; Add &ldquo;{adoptQuery.trim()}&rdquo; as New Student</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto rounded-xl border border-border bg-background divide-y divide-border">
                  {filteredAdoptable.map((stu) => {
                    const busy = processingStudent === stu.id;
                    const clsLabel = stu.current_class_name || stu.class_name || stu.section_class;
                    return (
                      <div
                        key={`inline-adopt-${stu.id}`}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-muted/30"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-foreground truncate">{stu.full_name}</p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {[stu.grade || 'No grade', clsLabel ? `Currently in ${clsLabel}` : 'Unassigned'].join(' · ')}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(processingStudent)}
                          onClick={() => {
                            const action = adoptGradeMode === 'retain' ? 'retain' : 'promote';
                            const gradeArg =
                              adoptGradeMode !== 'auto' && adoptGradeMode !== 'retain'
                                ? adoptGradeMode
                                : defaultGradeLabel || undefined;
                            void onAdoptStudent(stu.id, action, gradeArg);
                          }}
                          className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg bg-primary px-3 py-1 text-[11px] font-black text-primary-foreground hover:opacity-95 disabled:opacity-45 touch-manipulation"
                        >
                          <span>{busy ? 'Adopting…' : '+ Adopt'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <button
                  type="button"
                  onClick={onOpenAddFromSchool}
                  className="font-bold text-primary hover:underline"
                >
                  Open Bulk School Picker ({availableStudents.length}) →
                </button>
                <button
                  type="button"
                  onClick={onOpenRegisterNew}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-3 py-1.5 text-[11px] font-bold text-foreground hover:bg-muted transition-colors"
                >
                  <PlusIcon className="h-3.5 w-3.5 text-primary" />
                  <span>Full Registration Form (with Parent Info)</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Confirmation, Ambiguous-Match Adopt & Undo feedback bar */}
      {confirmNotice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-emerald-800 dark:text-emerald-200">
            <span>✓ {confirmNotice.summary}</span>
            <div className="flex items-center gap-2">
              {canUndoClearReturning && onUndoClearReturning && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={onUndoClearReturning}
                  className="rounded-lg border border-amber-600/40 bg-background px-2.5 py-1 text-[11px] font-black text-foreground hover:bg-muted"
                >
                  Undo Clear (Restore {clearedReturningCount})
                </button>
              )}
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

          {confirmNotice.ambiguous && confirmNotice.ambiguous.length > 0 && (
            <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 space-y-2">
              <p className="text-[11px] font-black text-amber-900 dark:text-amber-200">
                Existing student(s) found in this school — tap to adopt &amp; transfer (prevents duplicates):
              </p>
              {confirmNotice.ambiguous.map((row) => (
                <div key={`hub-amb-${row.input}`} className="space-y-1">
                  <p className="text-[11px] font-bold text-foreground">{row.input}:</p>
                  <div className="flex flex-wrap gap-1.5">
                    {row.candidates.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        disabled={Boolean(processingStudent)}
                        onClick={() => void onAdoptStudent(c.id, 'promote', selectedGrade || defaultGradeLabel || undefined)}
                        className="rounded-lg border border-primary/35 bg-card px-2.5 py-1 text-[11px] font-black text-primary hover:bg-primary/10 disabled:opacity-50"
                      >
                        + Adopt &amp; Transfer {c.full_name}
                        {c.grade ? ` (${c.grade})` : ''}
                        {c.current_class_name ? ` · ${c.current_class_name}` : ''}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {confirmNotice.errors && confirmNotice.errors.length > 0 && (
            <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
              {confirmNotice.errors.map((e) => `${e.input}: ${e.error}`).join(' · ')}
            </p>
          )}
        </div>
      )}
    </>
  );
}
