// @refresh reset
'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import {
  AcademicCapIcon, PlusIcon, ClockIcon, CheckCircleIcon,
  ExclamationTriangleIcon, EyeIcon, TrashIcon, PlayIcon,
  MagnifyingGlassIcon, DocumentCheckIcon, ChartBarIcon, PencilIcon,
  BookOpenIcon, CommandLineIcon, ClipboardDocumentListIcon, RocketLaunchIcon,
  PrinterIcon, DocumentDuplicateIcon, BuildingOfficeIcon, UserGroupIcon,
  ArrowPathIcon, LockOpenIcon, LockClosedIcon,
} from '@/lib/icons';
import { isFinalCbtScore } from '@/lib/cbt/final-score';
import { answersAreOut } from '@/lib/cbt/practice';
import { saveExam } from '@/lib/cbt/save-exam';
import { MOBILE_PAGE_BOTTOM } from '@/components/mobile/mobile-styles';
import { AnswersToCheck } from '@/components/exams/AnswersToCheck';
import { CopyExamModal, type CopyExamTarget } from '@/components/exams/CopyExamModal';
import {
  analyzeCbtExamRow,
  groupExamsBySchool,
  type CbtExamIntelligence,
  type ExamLifecycleState,
} from '@/lib/exams/exam-intelligence';

type StatusFilterKey =
  | 'all'
  | 'live_now'
  | 'needs_attention'
  | 'needs_grading'
  | 'active'
  | 'draft'
  | 'paper'
  | 'expired';

const LIFECYCLE_BADGE: Record<ExamLifecycleState, { label: string; cls: string; bar: string }> = {
  live_now: {
    label: 'Going on now',
    cls: 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-500/40',
    bar: 'bg-emerald-500',
  },
  active: {
    label: 'Open',
    cls: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30',
    bar: 'bg-emerald-600 dark:bg-emerald-500',
  },
  scheduled: {
    label: 'Opens later',
    cls: 'bg-sky-500/15 text-sky-800 dark:text-sky-300 border-sky-500/30',
    bar: 'bg-sky-500',
  },
  expired: {
    label: 'Closed',
    cls: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35',
    bar: 'bg-amber-500',
  },
  paper: {
    label: 'On paper',
    cls: 'bg-violet-500/15 text-violet-900 dark:text-violet-200 border-violet-500/35',
    bar: 'bg-violet-500',
  },
  draft: {
    label: 'Not open yet',
    cls: 'bg-muted text-muted-foreground border-border',
    bar: 'bg-muted-foreground/30',
  },
};

export default function CBTPage() {
  const { profile, loading: authLoading, profileLoading } = useAuth();
  const [exams, setExams] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<'all' | 'examination' | 'evaluation'>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilterKey>('all');
  const [schoolFilter, setSchoolFilter] = useState<string>('all');
  const [groupBySchool, setGroupBySchool] = useState<boolean>(true);
  const [showAllTerms, setShowAllTerms] = useState<boolean>(false);
  const [copyTarget, setCopyTarget] = useState<CopyExamTarget | null>(null);

  const isStaff = profile?.role === 'admin' || profile?.role === 'teacher' || profile?.role === 'school';
  const canMark = profile?.role === 'admin' || profile?.role === 'teacher';
  const canManageExams = profile?.role === 'admin' || profile?.role === 'teacher';

  const loadExams = useCallback(async (quietly = false) => {
    if (!profile) return;
    if (!quietly) setLoading(true);
    try {
      const url = isStaff && showAllTerms ? '/api/cbt/exams?all_sessions=1' : '/api/cbt/exams';
      if (isStaff) {
        const res = await fetch(url, { cache: 'no-store' });
        const json = await res.json().catch(() => ({}));
        setExams(json.data ?? []);
      } else {
        const [exmRes, sesRes] = await Promise.all([
          fetch('/api/cbt/exams', { cache: 'no-store' }),
          fetch('/api/cbt/sessions', { cache: 'no-store' }),
        ]);
        const [exmJson, sesJson] = await Promise.all([
          exmRes.json().catch(() => ({})),
          sesRes.json().catch(() => ({})),
        ]);
        setExams(exmJson.data ?? []);
        setSessions(sesJson.data ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [profile, isStaff, showAllTerms]);

  useEffect(() => {
    if (authLoading || profileLoading || !profile) return;
    void loadExams();
  }, [authLoading, profileLoading, profile, loadExams]);

  const handleDelete = async (id: string, title: string) => {
    if (!confirm(`Delete exam "${title}"? All student sessions and questions will also be removed.`)) return;
    setDeleting(id);
    try {
      const res = await fetch(`/api/cbt/exams/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        alert(j.error || 'Delete failed');
      } else {
        setExams((prev) => prev.filter((e) => e.id !== id));
      }
    } finally {
      setDeleting(null);
    }
  };

  const handleToggleActive = async (exam: any) => {
    if (exam.is_active && (exam.cbt_sessions ?? []).some((sat: any) => sat.status !== 'in_progress') && !confirm('Close this test? Learners who wrote it will see the right answers.')) return;
    setTogglingId(exam.id);
    try {
      const nextActive = !exam.is_active;
      const res = await saveExam(`/api/cbt/exams/${exam.id}`, 'PATCH', { is_active: nextActive });
      if (!res.ok) {
        alert(res.json.error || 'Could not update exam status.');
      } else {
        setExams((prev) => prev.map((item) => (item.id === exam.id ? { ...item, is_active: nextActive } : item)));
      }
    } finally {
      setTogglingId(null);
    }
  };

  // Enrich every exam once with smart health & recognition metadata
  const analyzedExams = useMemo(() => {
    const nowMs = Date.now();
    return exams.map((exam) => ({
      exam,
      intel: analyzeCbtExamRow(exam, nowMs),
    }));
  }, [exams]);

  const schoolOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { intel } of analyzedExams) {
      counts.set(intel.schoolName, (counts.get(intel.schoolName) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => {
        if (a === 'Unassigned School') return 1;
        if (b === 'Unassigned School') return -1;
        return a.localeCompare(b);
      })
      .map(([name, count]) => ({ name, count }));
  }, [analyzedExams]);

  const stats = useMemo(() => {
    let activeCount = 0;
    let liveExamsCount = 0;
    let liveSittingsCount = 0;
    let pendingGradingExams = 0;
    let pendingGradingCount = 0;
    let needsAttentionCount = 0;
    let draftCount = 0;
    let paperCount = 0;
    let expiredCount = 0;
    let totalSessions = 0;
    let busiestLiveExam: any = null;
    let busiestLiveCount = 0;
    let nextGradeExam: any = null;
    let nextGradeCount = 0;

    for (const { exam, intel } of analyzedExams) {
      totalSessions += intel.attemptCount;
      if (exam.is_active) activeCount += 1;
      if (intel.lifecycle === 'draft') draftCount += 1;
      if (intel.lifecycle === 'paper') paperCount += 1;
      if (intel.lifecycle === 'expired') expiredCount += 1;
      if (intel.liveCount > 0) {
        liveExamsCount += 1;
        liveSittingsCount += intel.liveCount;
        if (intel.liveCount > busiestLiveCount) {
          busiestLiveCount = intel.liveCount;
          busiestLiveExam = exam;
        }
      }
      if (intel.pendingGradingCount > 0) {
        pendingGradingExams += 1;
        pendingGradingCount += intel.pendingGradingCount;
        if (intel.pendingGradingCount > nextGradeCount) {
          nextGradeCount = intel.pendingGradingCount;
          nextGradeExam = exam;
        }
      }
      if (intel.needsAttention) needsAttentionCount += 1;
    }

    if (!busiestLiveExam) {
      busiestLiveExam = analyzedExams.find(({ exam }) => exam.is_active)?.exam ?? null;
    }

    return {
      total: analyzedExams.length,
      activeCount,
      liveExamsCount,
      liveSittingsCount,
      pendingGradingExams,
      pendingGradingCount,
      needsAttentionCount,
      draftCount,
      paperCount,
      expiredCount,
      totalSessions,
      busiestLiveExam,
      nextGradeExam,
    };
  }, [analyzedExams]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return analyzedExams.filter(({ exam, intel }) => {
      const matchesSearch =
        !q ||
        (exam.title ?? '').toLowerCase().includes(q) ||
        intel.schoolName.toLowerCase().includes(q) ||
        (intel.className ?? '').toLowerCase().includes(q) ||
        (intel.subjectName ?? '').toLowerCase().includes(q) ||
        (intel.teacherName ?? '').toLowerCase().includes(q);

      const matchesType = typeFilter === 'all' || intel.examType === typeFilter;
      const matchesSchool = schoolFilter === 'all' || intel.schoolName === schoolFilter;

      const matchesStatus =
        statusFilter === 'all'
          ? true
          : statusFilter === 'live_now'
            ? intel.liveCount > 0
            : statusFilter === 'needs_attention'
              ? intel.needsAttention
              : statusFilter === 'needs_grading'
                ? intel.pendingGradingCount > 0
                : statusFilter === 'active'
                  ? intel.lifecycle === 'active' || intel.lifecycle === 'live_now' || intel.lifecycle === 'scheduled'
                  : statusFilter === 'draft' || statusFilter === 'paper'
                    ? intel.lifecycle === statusFilter
                    : intel.lifecycle === 'expired';

      return matchesSearch && matchesType && matchesSchool && matchesStatus;
    });
  }, [analyzedExams, search, typeFilter, schoolFilter, statusFilter]);

  const groupedBySchool = useMemo(
    () => groupExamsBySchool(filtered, (row) => row.intel.schoolName),
    [filtered],
  );

  const shouldShowSchoolGroups = isStaff && groupBySchool && schoolFilter === 'all' && schoolOptions.length > 1;
  const getStudentSession = (examId: string) => sessions.find((s) => s.exam_id === examId);

  const renderExamCard = (exam: any, intel: CbtExamIntelligence) => {
    const studentSession = !isStaff ? getStudentSession(exam.id) : null;
    // A learner only sees a closed test they have written, so it is never "not open yet" to them.
    const badge = LIFECYCLE_BADGE[studentSession && !exam.is_active ? 'expired' : intel.lifecycle];
    const available = intel.lifecycle === 'active' || intel.lifecycle === 'live_now';
    const checkAnswers = intel.alerts.some((a) => a.code === 'low_avg_check_keys' || a.code === 'wrong_answers');
    const onPaper = intel.lifecycle === 'paper';

    const primaryCtaLabel =
      intel.liveCount > 0
        ? `Watch (${intel.liveCount})`
        : intel.pendingGradingCount > 0
          ? `Mark (${intel.pendingGradingCount})`
          : checkAnswers
            ? 'Correct the answers'
            : onPaper && canManageExams
              ? 'Type marks'
              : 'Open';

    return (
      <div
        key={exam.id}
        className="group relative rounded-2xl bg-card border border-border hover:border-primary/40 transition-all overflow-hidden shadow-sm hover:shadow-md"
      >
        {/* Left status bar */}
        <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${badge.bar}`} />

        <div className="p-4 pl-5 sm:p-5 sm:pl-6 space-y-3">
          {/* Top row: School / Class / Teacher recognition + Lifecycle */}
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
            <div className="flex-1 min-w-0 space-y-1.5">
              {isStaff && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                  <span className="inline-flex items-center gap-1 rounded-md bg-muted/70 border border-border px-2 py-0.5 text-foreground">
                    <BuildingOfficeIcon className="w-3 h-3 text-primary shrink-0" />
                    <span className="truncate max-w-[200px]">{intel.schoolName}</span>
                  </span>
                  {intel.className ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 border border-primary/25 px-2 py-0.5 text-primary">
                      <UserGroupIcon className="w-3 h-3 shrink-0" />
                      <span>{intel.className}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-amber-800 dark:text-amber-300">
                      No class linked
                    </span>
                  )}
                  {intel.teacherName && (
                    <span className="text-muted-foreground font-semibold">
                      · By {intel.teacherName}
                    </span>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/dashboard/cbt/${exam.id}`}
                  className="font-black text-foreground hover:text-primary text-base leading-snug transition-colors"
                >
                  {exam.title}
                </Link>
                <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border ${badge.cls}`}>
                  {intel.lifecycle === 'live_now' && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />}
                  {badge.label}
                </span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                  intel.examType === 'evaluation'
                    ? 'bg-sky-500/10 text-sky-800 dark:text-sky-300 border-sky-500/30'
                    : 'bg-indigo-500/10 text-indigo-800 dark:text-indigo-300 border-indigo-500/30'
                }`}>
                  {intel.examType === 'evaluation' ? 'Quiz / Test' : 'Exam'}
                </span>
                {isStaff && exam.metadata?.result_eligible === false && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-border bg-muted/50 text-muted-foreground">
                    Practice only
                  </span>
                )}
                {!isStaff && studentSession && (
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                    studentSession.status === 'in_progress'
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                      : studentSession.status === 'passed'
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                        : studentSession.status === 'failed'
                          ? 'bg-rose-500/20 text-rose-700 dark:text-rose-400 border-rose-500/30'
                          : studentSession.status === 'pending_grading'
                            ? 'bg-amber-500/20 text-amber-700 dark:text-amber-400 border-amber-500/30'
                            : 'bg-primary/20 text-primary border-primary/30'
                  }`}>
                    {studentSession.status === 'in_progress'
                      ? 'In Progress'
                      : studentSession.status === 'passed'
                        ? `Passed · ${studentSession.score}%`
                        : studentSession.status === 'failed'
                          ? `Failed · ${studentSession.score}%`
                          : studentSession.status === 'pending_grading'
                            ? 'Being marked'
                            : 'Submitted'}
                  </span>
                )}
              </div>

              {/* Clean metadata line */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {intel.subjectName && (
                  <span className="inline-flex items-center gap-1 font-bold text-foreground/80">
                    <BookOpenIcon className="w-3.5 h-3.5 text-primary" />
                    {intel.subjectName}
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <ClockIcon className="w-3.5 h-3.5" />
                  {exam.duration_minutes ?? 30} min
                </span>
                <span>{intel.questionCount} question{intel.questionCount === 1 ? '' : 's'}</span>
                <span>Pass: {exam.passing_score ?? 70}%</span>
                {isStaff && (
                  <span className="font-bold text-foreground tabular-nums">
                    {intel.attemptCount} taken
                    {intel.avgScore !== null ? ` · Avg ${intel.avgScore}%` : ''}
                    {intel.passRate !== null ? ` · ${intel.passRate}% passed` : ''}
                  </span>
                )}
              </div>
            </div>

            {/* Right: Mobile-First Labeled Action Controls */}
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 flex-shrink-0 w-full sm:w-auto">
              {isStaff ? (
                <>
                  <Link
                    href={`/dashboard/cbt/${exam.id}?print=1`}
                    title="Print the exam or save as PDF"
                    aria-label={`Print ${exam.title} PDF`}
                    className="inline-flex min-h-10 sm:min-h-9 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-black text-primary-foreground hover:opacity-95 transition-colors shadow-sm"
                  >
                    <PrinterIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>Print PDF</span>
                  </Link>

                  {canManageExams && (
                    <Link
                      href={`/dashboard/cbt/${exam.id}/edit`}
                      title="Edit exam questions & settings"
                      aria-label={`Edit ${exam.title}`}
                      className="inline-flex min-h-10 sm:min-h-9 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3 py-2 text-xs font-black text-white transition-colors shadow-sm"
                    >
                      <PencilIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>Edit</span>
                    </Link>
                  )}

                  <Link
                    href={`/dashboard/cbt/${exam.id}${primaryCtaLabel === 'Correct the answers' ? '?fix=1' : ''}`}
                    className={`inline-flex min-h-10 sm:min-h-9 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                      checkAnswers
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-900 dark:text-amber-200 hover:bg-amber-500/25'
                        : intel.liveCount > 0
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/25'
                          : 'border-border bg-background text-foreground hover:bg-muted'
                    }`}
                  >
                    <EyeIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>{primaryCtaLabel}</span>
                  </Link>

                  {canManageExams && !onPaper && (
                    <button
                      type="button"
                      disabled={togglingId === exam.id}
                      onClick={() => void handleToggleActive(exam)}
                      title={exam.is_active ? 'Learners can no longer start it' : 'Learners can start it'}
                      className={`inline-flex min-h-10 sm:min-h-9 items-center justify-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-bold transition-colors disabled:opacity-50 ${
                        exam.is_active
                          ? 'border-border bg-background text-muted-foreground hover:border-amber-500/40 hover:text-amber-700 dark:hover:text-amber-300'
                          : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/20'
                      }`}
                    >
                      {exam.is_active ? <LockClosedIcon className="w-3.5 h-3.5 shrink-0" /> : <LockOpenIcon className="w-3.5 h-3.5 shrink-0" />}
                      <span>{exam.is_active ? 'Close' : 'Open to learners'}</span>
                    </button>
                  )}

                  {canManageExams && (
                    <button
                      type="button"
                      onClick={() =>
                        setCopyTarget({
                          id: exam.id,
                          title: exam.title,
                          class_id: exam.class_id,
                          school_id: exam.school_id,
                          questionCount: exam.total_questions,
                        })
                      }
                      aria-label={`Copy exam ${exam.title} to another class`}
                      title="Copy exam to another class or section"
                      className="inline-flex min-h-10 sm:min-h-9 items-center justify-center gap-1 rounded-xl border border-border bg-background px-2.5 py-2 text-xs font-bold text-foreground hover:border-primary/40 hover:bg-muted transition-colors"
                    >
                      <DocumentDuplicateIcon className="w-3.5 h-3.5 text-primary shrink-0" />
                      <span>Copy</span>
                    </button>
                  )}

                  {canManageExams && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(exam.id, exam.title)}
                      disabled={deleting === exam.id}
                      aria-label={`Delete exam ${exam.title}`}
                      title="Delete exam"
                      className="inline-flex min-h-10 sm:min-h-9 items-center justify-center gap-1 rounded-xl border border-border bg-background px-2.5 py-2 text-xs font-bold text-rose-600 dark:text-rose-400 hover:border-rose-500/40 hover:bg-rose-500/10 transition-colors disabled:opacity-40"
                    >
                      <TrashIcon className="w-3.5 h-3.5 shrink-0" />
                      <span className="sm:hidden">Delete</span>
                    </button>
                  )}
                </>
              ) : studentSession && studentSession.status === 'in_progress' ? (
                <Link
                  href={`/dashboard/cbt/${exam.id}/take`}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs uppercase tracking-wider px-5 py-3 min-h-[44px] sm:py-2.5 sm:min-h-0 shadow-sm transition-colors"
                >
                  <PlayIcon className="w-4 h-4" /> Resume Exam
                </Link>
              ) : studentSession ? (
                <Link
                  href={`/dashboard/cbt/${exam.id}`}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-xl bg-card hover:bg-muted text-foreground font-black text-xs uppercase tracking-wider px-5 py-3 min-h-[44px] sm:py-2.5 sm:min-h-0 border border-border transition-colors"
                >
                  <EyeIcon className="w-4 h-4" /> {answersAreOut(exam) ? 'See answers and practise' : 'See my score'}
                </Link>
              ) : available ? (
                <Link
                  href={`/dashboard/cbt/${exam.id}/take`}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs uppercase tracking-wider px-5 py-3 min-h-[44px] sm:py-2.5 sm:min-h-0 shadow-sm transition-colors"
                >
                  <PlayIcon className="w-4 h-4" /> Start Exam
                </Link>
              ) : (
                <span className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-xl text-muted-foreground font-black text-xs uppercase tracking-wider px-5 py-3 min-h-[44px] sm:py-2.5 sm:min-h-0 border border-border bg-muted/40">
                  <ExclamationTriangleIcon className="w-4 h-4" />
                  {intel.lifecycle === 'expired' ? 'Expired' : 'Scheduled'}
                </span>
              )}
            </div>
          </div>

          {/* Smart Health Alerts (only shown when something needs attention) */}
          {isStaff && intel.alerts.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {intel.alerts.map((alert) => (
                <div
                  key={alert.code}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                    alert.tone === 'danger'
                      ? 'border-rose-500/35 bg-rose-500/10 text-rose-900 dark:text-rose-200'
                      : alert.tone === 'warning'
                        ? 'border-amber-500/35 bg-amber-500/10 text-amber-950 dark:text-amber-200'
                        : 'border-sky-500/35 bg-sky-500/10 text-sky-900 dark:text-sky-200'
                  }`}
                >
                  <span className="font-semibold flex items-center gap-1.5">
                    <ExclamationTriangleIcon className="w-3.5 h-3.5 shrink-0" />
                    {alert.label}
                  </span>
                  {alert.actionHref && alert.actionLabel && (
                    <Link
                      href={alert.actionHref}
                      className="shrink-0 rounded-lg bg-background/80 border border-current/25 px-2.5 py-1 text-[11px] font-black hover:bg-background transition-colors"
                    >
                      {alert.actionLabel} →
                    </Link>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Student score bar */}
          {!isStaff && studentSession?.score != null && isFinalCbtScore(studentSession) && (
            <div className="border-t border-border pt-3">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Your Score</span>
                <span className="text-xs font-bold text-muted-foreground">
                  {studentSession.score}% (Pass mark: {exam.passing_score ?? 70}%)
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-muted overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${studentSession.score >= (exam.passing_score ?? 70) ? 'bg-emerald-600' : 'bg-rose-600'}`}
                  style={{ width: `${Math.min(studentSession.score, 100)}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  if (authLoading || profileLoading || loading) {
    return (
      <div className="min-h-screen bg-background text-foreground mobile-page-root">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
          <div className="h-32 rounded-3xl bg-card border border-border animate-pulse" />
          <div className="h-14 rounded-2xl bg-card border border-border animate-pulse" />
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-28 rounded-2xl bg-card border border-border animate-pulse" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen bg-background text-foreground ${MOBILE_PAGE_BOTTOM}`}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">

        {/* ── ASSESSMENT & EXAM HUB TAB BAR ── */}
        <div className="flex flex-wrap items-center gap-1 bg-card border border-border rounded-xl p-1 w-full sm:w-fit">
          <Link
            href="/dashboard/assignments"
            className="flex items-center gap-2 px-3 sm:px-4 py-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 text-xs sm:text-sm font-bold transition-all"
          >
            <ClipboardDocumentListIcon className="w-4 h-4" /> Assignments
          </Link>
          <Link
            href="/dashboard/projects"
            className="flex items-center gap-2 px-3 sm:px-4 py-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 text-xs sm:text-sm font-bold transition-all"
          >
            <RocketLaunchIcon className="w-4 h-4" /> Projects
          </Link>
          <span className="flex items-center gap-2 px-3 sm:px-4 py-2 rounded-lg bg-primary text-white text-xs sm:text-sm font-black">
            <CommandLineIcon className="w-4 h-4" /> Tests and exams
          </span>
          {canMark && (
            <>
              <Link
                href="/dashboard/grades"
                className="flex items-center gap-2 px-3 sm:px-4 py-2 rounded-lg text-primary hover:bg-primary/10 text-xs sm:text-sm font-black transition-all"
              >
                <AcademicCapIcon className="w-4 h-4" /> Mark work
              </Link>
              <Link
                href="/dashboard/reports/builder"
                className="flex items-center gap-2 px-3 sm:px-4 py-2 rounded-lg text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 text-xs sm:text-sm font-black transition-all"
              >
                <ChartBarIcon className="w-4 h-4" /> Write Reports
              </Link>
            </>
          )}
        </div>

        {/* ── HERO HEADER ── */}
        <div className="relative overflow-hidden border border-border/80 bg-card rounded-3xl p-5 sm:p-7 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-primary to-indigo-600 flex items-center justify-center shadow-lg shadow-primary/25 flex-shrink-0">
                <AcademicCapIcon className="w-6 h-6 sm:w-7 sm:h-7 text-white" />
              </div>
              <div>
                <span className="inline-block px-2.5 py-0.5 bg-primary/10 text-primary border border-primary/20 text-[10px] font-black uppercase tracking-widest rounded-full mb-1">
                  {isStaff ? 'On a screen or on paper' : 'Your tests'}
                </span>
                <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground leading-tight">
                  Tests and exams
                </h1>
                <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                  {isStaff
                    ? 'Set it, watch it, mark it and correct it here. Every mark goes to the results.'
                    : 'Take your tests and see your marks.'}
                </p>
              </div>
            </div>

            {canManageExams && (
              <div className="flex flex-wrap items-center gap-2">
                {stats.busiestLiveExam && stats.liveSittingsCount > 0 && (
                  <Link
                    href={`/dashboard/cbt/${stats.busiestLiveExam.id}`}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-black text-primary-foreground shadow-sm hover:opacity-95"
                  >
                    <EyeIcon className="w-4 h-4" />
                    Watch now ({stats.liveSittingsCount})
                  </Link>
                )}
                <Link
                  href="/dashboard/cbt/new"
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs uppercase tracking-wider px-5 py-2.5 shadow-sm transition-colors"
                >
                  <PlusIcon className="w-4 h-4" /> New test or exam
                </Link>
              </div>
            )}
          </div>

          {/* Clean Staff Summary Bar */}
          {isStaff && (
            <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-4 border-t border-border">
              <div className="rounded-xl border border-border bg-background/60 px-3.5 py-2.5">
                <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">All</p>
                <p className="text-xl font-black text-foreground tabular-nums">{stats.total}</p>
              </div>
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3.5 py-2.5">
                <p className="text-[10px] font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300">Open</p>
                <p className="text-xl font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {stats.activeCount}
                  {stats.liveSittingsCount > 0 && (
                    <span className="ml-1.5 text-xs font-bold">({stats.liveSittingsCount} sitting now)</span>
                  )}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/60 px-3.5 py-2.5">
                <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Papers taken</p>
                <p className="text-xl font-black text-primary tabular-nums">{stats.totalSessions}</p>
              </div>
              <button
                type="button"
                onClick={() => setStatusFilter(stats.needsAttentionCount > 0 ? 'needs_attention' : 'all')}
                className={`text-left rounded-xl border px-3.5 py-2.5 transition-colors ${
                  stats.needsAttentionCount > 0
                    ? 'border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/15'
                    : 'border-border bg-background/60'
                }`}
              >
                <p className={`text-[10px] font-black uppercase tracking-wider ${
                  stats.needsAttentionCount > 0 ? 'text-amber-900 dark:text-amber-200' : 'text-muted-foreground'
                }`}>
                  Needs you
                </p>
                <p className={`text-xl font-black tabular-nums ${
                  stats.needsAttentionCount > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-600 dark:text-emerald-400'
                }`}>
                  {stats.needsAttentionCount > 0 ? `${stats.needsAttentionCount} exam${stats.needsAttentionCount === 1 ? '' : 's'}` : 'Nothing'}
                </p>
              </button>
            </div>
          )}
        </div>

        {canManageExams && (
          <AnswersToCheck
            exams={analyzedExams.filter(({ exam }) => Number(exam.doubtful_answers ?? 0) > 0).map(({ exam, intel }) => ({ id: exam.id, title: exam.title, where: [intel.schoolName, intel.className].filter(Boolean).join(', '), doubts: Number(exam.doubtful_answers) })).sort((a, b) => b.doubts - a.doubts)}
            taken={analyzedExams.filter(({ intel }) => intel.submittedCount > 0 && intel.lifecycle !== 'paper').map(({ exam }) => exam.id)}
            onDone={() => void loadExams(true)}
          />
        )}

        {/* ── SMART FILTER & SCHOOL RECOGNITION BAR ── */}
        <div className="space-y-3">
          {/* 1-tap School Filter Pills (Staff with 2+ schools) */}
          {isStaff && schoolOptions.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSchoolFilter('all')}
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${
                  schoolFilter === 'all'
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                <BuildingOfficeIcon className="h-3.5 w-3.5" />
                All Schools ({stats.total})
              </button>
              {schoolOptions.map((s) => {
                const active = schoolFilter === s.name;
                return (
                  <button
                    key={s.name}
                    type="button"
                    onClick={() => setSchoolFilter(active ? 'all' : s.name)}
                    className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${
                      active
                        ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                        : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground'
                    }`}
                  >
                    <span className="max-w-[180px] truncate">{s.name}</span>
                    <span className={`rounded-full px-1.5 py-0.2 text-[10px] font-black ${active ? 'bg-white/20' : 'bg-muted'}`}>
                      {s.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Status Filter Pills (Staff) */}
          {isStaff && (
            <div className="flex flex-wrap items-center gap-1.5">
              {([
                { key: 'all', label: 'All', count: stats.total },
                ...(stats.liveExamsCount > 0 ? [{ key: 'live_now' as const, label: 'Going on now', count: stats.liveExamsCount }] : []),
                ...(stats.needsAttentionCount > 0 ? [{ key: 'needs_attention' as const, label: 'Needs you', count: stats.needsAttentionCount }] : []),
                ...(stats.pendingGradingExams > 0 ? [{ key: 'needs_grading' as const, label: 'To mark', count: stats.pendingGradingExams }] : []),
                { key: 'active', label: 'Open', count: stats.activeCount },
                { key: 'draft', label: 'Not open yet', count: stats.draftCount },
                ...(stats.paperCount > 0 ? [{ key: 'paper' as const, label: 'On paper', count: stats.paperCount }] : []),
                ...(stats.expiredCount > 0 ? [{ key: 'expired' as const, label: 'Closed', count: stats.expiredCount }] : []),
              ] as Array<{ key: StatusFilterKey; label: string; count: number }>).map((pill) => {
                const active = statusFilter === pill.key;
                const isAlertPill = pill.key === 'needs_attention';
                return (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => setStatusFilter(pill.key)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-black transition-colors ${
                      active
                        ? isAlertPill
                          ? 'border-amber-600 bg-amber-600 text-white'
                          : 'border-primary bg-primary text-primary-foreground'
                        : isAlertPill
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200 hover:bg-amber-500/20'
                          : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <span>{pill.label}</span>
                    <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${active ? 'bg-white/20' : 'bg-muted'}`}>
                      {pill.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Search + Controls Row */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <MagnifyingGlassIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="text"
                aria-label="Search exams by title, school, class, subject, or teacher"
                placeholder={isStaff ? 'Search by exam title, school, class, subject, or teacher…' : 'Search exams or subjects…'}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-xl pl-10 pr-4 py-2.5 bg-card border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors shadow-sm"
              />
            </div>

            <select
              aria-label="Filter by exam type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | 'examination' | 'evaluation')}
              className="rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs font-bold text-foreground focus:outline-none focus:border-primary shadow-sm"
            >
              <option value="all">All Types</option>
              <option value="examination">Exams</option>
              <option value="evaluation">Quizzes / Tests</option>
            </select>

            {isStaff && schoolOptions.length > 1 && schoolFilter === 'all' && (
              <button
                type="button"
                onClick={() => setGroupBySchool((v) => !v)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-bold transition-colors shadow-sm ${
                  groupBySchool
                    ? 'border-primary/40 bg-primary/10 text-primary'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                <BuildingOfficeIcon className="w-4 h-4" />
                {groupBySchool ? 'Grouped by School' : 'Group by School'}
              </button>
            )}

            {isStaff && (
              <button
                type="button"
                onClick={() => setShowAllTerms((v) => !v)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-bold transition-colors shadow-sm ${
                  showAllTerms
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                {showAllTerms ? 'All Terms' : 'Current Term'}
              </button>
            )}

            <button
              type="button"
              onClick={() => void loadExams()}
              aria-label="Refresh"
              title="Refresh exams"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs font-bold text-muted-foreground hover:text-foreground transition-colors shadow-sm"
            >
              <ArrowPathIcon className="w-4 h-4" />
              <span className="sm:hidden">Refresh</span>
            </button>
          </div>
        </div>

        {/* ── EXAM LIST (Grouped by School for clarity, or flat when filtered) ── */}
        {filtered.length === 0 ? (
          <div className="text-center py-16 px-4 rounded-3xl bg-card border border-dashed border-border shadow-sm">
            <AcademicCapIcon className="w-12 h-12 mx-auto text-muted-foreground/60 mb-3" />
            <p className="text-base font-black text-foreground">Nothing here</p>
            <p className="text-sm text-muted-foreground mt-1">
              {search || statusFilter !== 'all' || schoolFilter !== 'all' || typeFilter !== 'all'
                ? 'Clear a filter, or press Current Term to see all terms.'
                : isStaff
                  ? 'Press New test or exam to set the first one.'
                  : 'No exams are open for you right now.'}
            </p>
            {(search || statusFilter !== 'all' || schoolFilter !== 'all' || typeFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('all');
                  setSchoolFilter('all');
                  setTypeFilter('all');
                }}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-4 py-2 text-xs font-bold text-foreground hover:bg-muted"
              >
                Clear All Filters
              </button>
            )}
          </div>
        ) : shouldShowSchoolGroups ? (
          <div className="space-y-6">
            {groupedBySchool.map((group) => (
              <section key={group.schoolName} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <BuildingOfficeIcon className="w-4 h-4 text-primary shrink-0" />
                    <h2 className="text-sm font-black text-foreground truncate">{group.schoolName}</h2>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-black text-muted-foreground">
                      {group.items.length} exam{group.items.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSchoolFilter(group.schoolName)}
                    className="text-[11px] font-bold text-primary hover:underline shrink-0"
                  >
                    Filter to school →
                  </button>
                </div>
                <div className="space-y-2.5">
                  {group.items.map(({ exam, intel }) => renderExamCard(exam, intel))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map(({ exam, intel }) => renderExamCard(exam, intel))}
          </div>
        )}
      </div>

      <CopyExamModal
        exam={copyTarget}
        onClose={() => setCopyTarget(null)}
        onCopied={() => {
          void loadExams();
        }}
      />
    </div>
  );
}
