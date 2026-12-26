'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/auth-context';
import {
  CheckCircleIcon,
  StarIcon,
  ExclamationTriangleIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  SparklesIcon,
} from '@/lib/icons';
import { GradingAssessmentView } from '@/components/grading/GradingAssessmentView';
import { ClassPaperMarking } from '@/components/grading/ClassPaperMarking';
import { learnerReportHref } from '@/components/reports/LearnerReportFlowStrip';
import Link from 'next/link';
import { fetchJsonWithTimeout } from '@/lib/async-timeout';
import { roleHasCapability } from '@/lib/auth/capabilities';
import { buildGradingReviewQueue, pilesOf, type GradingReviewFilter } from '@/lib/grading-review-queue';
import { gradeAssignmentRubric } from '@/lib/assignments/grading';

// ─── Types ────────────────────────────────────────────────────────────────────

type GradingScope = {
  term_id?: string | null;
  term_label?: string | null;
  class_id?: string | null;
  class_name?: string | null;
};

interface CbtQueueItem {
  id: string;
  exam_id: string;
  status: string | null;
  score: number | null;
  end_time: string | null;
  portal_users?: { full_name: string; email: string };
  cbt_exams?: {
    id: string;
    title: string;
    class_id?: string | null;
    school_id?: string | null;
    school_name?: string | null;
    classes?: { name?: string } | { name?: string }[] | null;
  };
}

interface WrittenQueueItem {
  id: string;
  exam_id: string;
  status: string | null;
  score: number | null;
  total_points: number | null;
  submitted_at: string | null;
  tab_switches: number | null;
  student?: { full_name: string | null; email: string | null } | null;
  exam?: { title?: string; courses?: { title?: string } | null } | null;
}

interface Submission {
  id: string;
  portal_user_id: string;
  assignment_id: string;
  status: string;
  submitted_at: string;
  grade: number | null;
  version: number;
  feedback: string | null;
  submission_text: string | null;
  file_url: string | null;
  ai_suggested_grade: number | null;
  ai_suggested_feedback?: string | null;
  grading_mode: string | null;
  grading_details?: {
    rubric_scores?: Array<{ criterionIndex: number; earned: number }>;
  } | null;
  portal_users?: { full_name: string; email: string; section_class?: string | null };
  assignments?: {
    title: string;
    max_points: number;
    grading_mode: string;
    assignment_type?: string | null;
    class_id?: string | null;
    school_id?: string | null;
    school_name?: string | null;
    course_id?: string | null;
    description?: string | null;
    instructions?: string | null;
    metadata?: { rubric?: Array<{ criterion: string; description?: string; maxPoints: number }> } | null;
    classes?: { id?: string; name?: string } | { id?: string; name?: string }[] | null;
    courses?: { id?: string; title?: string } | { id?: string; title?: string }[] | null;
  };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function classNameFromJoin(classes: unknown): string | null {
  if (!classes) return null;
  const row = Array.isArray(classes) ? classes[0] : classes;
  return (row as { name?: string } | null)?.name ?? null;
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function initials(name?: string) {
  if (!name) return '?';
  return name.split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase();
}

const MAX_QUEUE_PAGES = 100;

async function fetchAllAssignmentQueue(url: string) {
  const rows: Submission[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  let scope: GradingScope | null = null;

  for (let page = 0; page < MAX_QUEUE_PAGES; page += 1) {
    const pageUrl = new URL(url, window.location.origin);
    if (cursor) pageUrl.searchParams.set('cursor', cursor);
    const result = await fetchJsonWithTimeout(
      `${pageUrl.pathname}${pageUrl.search}`,
      { data: [], error: 'Assignment submissions timed out.' },
      'grading-assignments',
    ) as { data?: Submission[]; error?: string; nextCursor?: string | null; scope?: GradingScope };
    if (result.error) return { data: [] as Submission[], error: result.error, scope };
    rows.push(...(result.data ?? []));
    if (!scope && result.scope) scope = result.scope;
    if (!result.nextCursor) return { data: rows, scope };
    if (seen.has(result.nextCursor)) {
      return { data: [] as Submission[], error: 'Assignment queue pagination repeated a page.', scope };
    }
    seen.add(result.nextCursor);
    cursor = result.nextCursor;
  }

  return { data: [] as Submission[], error: 'Assignment queue is too large to load safely. Apply a class or term filter.', scope };
}

async function fetchAllOffsetQueue<T>(url: string, label: string, timeoutMessage: string) {
  const rows: T[] = [];
  const pageSize = 200;
  let scope: GradingScope | null = null;

  for (let page = 0; page < MAX_QUEUE_PAGES; page += 1) {
    const pageUrl = new URL(url, window.location.origin);
    pageUrl.searchParams.set('limit', String(pageSize));
    pageUrl.searchParams.set('offset', String(page * pageSize));
    const result = await fetchJsonWithTimeout(
      `${pageUrl.pathname}${pageUrl.search}`,
      { data: [], error: timeoutMessage },
      label,
    ) as {
      data?: T[];
      error?: string;
      pagination?: { has_more?: boolean };
      scope?: GradingScope;
    };
    if (result.error) return { data: [] as T[], error: result.error, scope };
    const pageRows = result.data ?? [];
    rows.push(...pageRows);
    if (!scope && result.scope) scope = result.scope;
    if (!result.pagination?.has_more) return { data: rows, scope };
    if (pageRows.length === 0) {
      return { data: [] as T[], error: `${label} stopped before the complete queue was loaded.`, scope };
    }
  }

  return { data: [] as T[], error: `${label} is too large to load safely. Apply a class or term filter.`, scope };
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function courseTitleFromJoin(courses: unknown): string | null {
  if (!courses) return null;
  const row = Array.isArray(courses) ? courses[0] : courses;
  return (row as { title?: string } | null)?.title ?? null;
}

function formatAssignmentKind(kind?: string | null): string {
  if (!kind) return 'Assignment';
  const k = kind.toLowerCase();
  if (k === 'homework') return 'Homework';
  if (k === 'project') return 'Project';
  if (k === 'quiz') return 'Quiz';
  if (k === 'coding') return 'Coding Task';
  if (k === 'exam') return 'Exam';
  if (k === 'presentation') return 'Presentation';
  return kind.charAt(0).toUpperCase() + kind.slice(1);
}

function QueueSidebar({
  submissions,
  activeIdx,
  saved,
  onSelect,
}: {
  submissions: Submission[];
  activeIdx: number;
  saved: Set<string>;
  onSelect: (i: number) => void;
}) {
  return (
    <aside className="hidden xl:flex flex-col gap-1 w-72 shrink-0">
      <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground px-1 mb-1">
        Queue · {submissions.length} pending
      </p>
      <div className="flex flex-col gap-1 max-h-[calc(100vh-220px)] overflow-y-auto pr-1">
        {submissions.map((s, idx) => {
          const cls = classNameFromJoin(s.assignments?.classes);
          const isActive = idx === activeIdx;
          const isDone = saved.has(s.id);
          return (
            <button
              key={s.id}
              onClick={() => onSelect(idx)}
              className={`w-full text-left rounded-xl border px-3.5 py-3 transition-all ${
                isActive
                  ? 'border-primary/50 bg-primary/10 shadow-md shadow-primary/5'
                  : isDone
                    ? 'border-emerald-500/20 bg-emerald-500/5 opacity-50'
                    : 'border-border bg-card hover:border-primary/30 hover:bg-card/80'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className={`text-[9px] font-black uppercase tracking-widest ${isActive ? 'text-primary' : 'text-muted-foreground'}`}>
                  #{idx + 1}
                </span>
                {isDone && <span className="text-[9px] font-black text-emerald-600 dark:text-emerald-400">✓ Graded</span>}
              </div>
              <p className={`text-xs font-bold truncate ${isActive ? 'text-foreground' : 'text-muted-foreground'}`}>
                {s.portal_users?.full_name ?? 'Student'}
              </p>
              <p className="text-[10px] text-muted-foreground truncate mt-0.5">
                {s.assignments?.title ?? 'Assignment'}
              </p>
              {cls && (
                <p className="text-[9px] text-primary/70 truncate mt-0.5">{cls}</p>
              )}
            </button>
          );
        })}
      </div>
    </aside>
  );
}

function QueueUnavailable({ label, onRetry }: { label: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-5 py-16 text-center">
      <ExclamationTriangleIcon className="h-10 w-10 text-rose-600 dark:text-rose-400" />
      <div>
        <p className="font-black text-foreground">{label} is temporarily unavailable</p>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">No empty or all-clear state is shown until the complete queue loads.</p>
      </div>
      <button type="button" onClick={onRetry} className="min-h-11 rounded-xl border border-rose-500/30 bg-card px-4 py-2 text-xs font-black text-rose-700 dark:text-rose-300">
        Try again
      </button>
    </div>
  );
}

// ─── The desk ─────────────────────────────────────────────────────────────────

/** Everything one person still has to mark, from every term: exams, projects and assignments in one list. */
export function MarkingDesk({ classId = '' }: { classId?: string }) {
  const { profile } = useAuth();
  const [open, setOpen] = useState<string | null>(null);
  const [examOpen, setExamOpen] = useState<{ id: string; title: string; where: string } | null>(null);
  const [room, setRoom] = useState(classId);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [cbtSessions, setCbtSessions] = useState<CbtQueueItem[]>([]);
  const [writtenAttempts, setWrittenAttempts] = useState<WrittenQueueItem[]>([]);
  const [scope, setScope] = useState<GradingScope | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeIdx, setActiveIdx] = useState(0);
  const [grade, setGrade] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [rubricScores, setRubricScores] = useState<Record<string, Record<number, string>>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [sourceErrors, setSourceErrors] = useState<Record<'assignments' | 'written' | 'cbt', string | null>>({
    assignments: null,
    written: null,
    cbt: null,
  });
  const [assignmentView, setAssignmentView] = useState<GradingReviewFilter>('priority');

  const mayGrade = roleHasCapability(profile?.role, 'grade');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [aJson, cJson, wJson] = await Promise.all([
      fetchAllAssignmentQueue('/api/grading/submissions?status=actionable&all_sessions=1'),
      fetchAllOffsetQueue<CbtQueueItem>(
        '/api/grading/cbt-sessions?all_sessions=1',
        'CBT response queue',
        'CBT sessions timed out.',
      ),
      fetchAllOffsetQueue<WrittenQueueItem>(
        '/api/grading/written-attempts',
        'Written exam queue',
        'Written exam reviews timed out.',
      ),
    ]);

    const nextSourceErrors = {
      assignments: aJson.error ?? null,
      cbt: cJson.error ?? null,
      written: wJson.error ?? null,
    };
    setSourceErrors(nextSourceErrors);
    const msgs = Object.values(nextSourceErrors).filter(Boolean);
    if (msgs.length) setError(msgs.join(' · '));

    const subs = (aJson.data ?? []) as Submission[];
    setSubmissions(subs);
    setCbtSessions((cJson.data ?? []) as CbtQueueItem[]);
    setWrittenAttempts((wJson.data ?? []) as WrittenQueueItem[]);
    setScope(aJson.scope ?? cJson.scope ?? null);
    setActiveIdx(0);

    // Preserve any existing teacher draft. AI suggestions remain visibly separate
    // until the teacher explicitly chooses Use AI draft or Accept AI.
    const g: Record<string, string> = {};
    const f: Record<string, string> = {};
    const r: Record<string, Record<number, string>> = {};
    for (const s of subs) {
      if (s.grade != null) g[s.id] = String(s.grade);
      if (s.feedback) f[s.id] = s.feedback;
      if (Array.isArray(s.grading_details?.rubric_scores)) {
        r[s.id] = Object.fromEntries(
          s.grading_details.rubric_scores.map((row) => [row.criterionIndex, String(row.earned)]),
        );
      }
    }
    setGrade(g);
    setFeedback(f);
    setRubricScores(r);
    setLoading(false);
  }, []);

  useEffect(() => { if (mayGrade) void loadAll(); }, [mayGrade, loadAll]);

  // ── Grading actions ──────────────────────────────────────────────────────

  async function doGrade(id: string, action: 'accept_ai' | 'override', andNext = false) {
    setSaving(id);
    setError(null);
    const submission = submissions.find(row => row.id === id);
    const body: Record<string, unknown> = {
      action,
      expected_version: submission?.version,
    };
    if (action === 'override') {
      const g = Number(grade[id]);
      if (!grade[id] || Number.isNaN(g)) { setSaving(null); return; }
      body.grade = g;
      body.feedback = feedback[id] || null;
    }
    try {
      const res = await fetch(`/api/grading/submissions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || 'Grading failed. Please try again.');
      }
      setSaved(prev => new Set([...prev, id]));
      setTimeout(() => {
        setSubmissions(prev => {
          const next = prev.filter(s => s.id !== id);
          const nextVisible = buildGradingReviewQueue(next.filter(s => s.assignment_id === open), assignmentView);
          setActiveIdx(index => Math.min(index, Math.max(0, nextVisible.length - 1)));
          return next;
        });
        setSaved(prev => { const n = new Set(prev); n.delete(id); return n; });
      }, andNext ? 500 : 700);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Grading failed. Please try again.');
    } finally {
      setSaving(null);
    }
  }

  async function doRubricGrade(
    id: string,
    rubric: Array<{ criterion: string; description?: string; maxPoints: number }>,
    maxPoints: number,
    andNext = false,
  ) {
    const scores = rubricScores[id] ?? {};
    const result = gradeAssignmentRubric(rubric, scores, maxPoints);
    if (result.error) {
      setError(result.error);
      return;
    }

    setSaving(id);
    setError(null);
    try {
      const res = await fetch(`/api/grading/submissions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rubric_scores: scores,
          feedback: feedback[id] || null,
          expected_version: submissions.find(row => row.id === id)?.version,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Rubric grade could not be saved. Please try again.');
      setSaved(prev => new Set([...prev, id]));
      setTimeout(() => {
        setSubmissions(prev => {
          const next = prev.filter(s => s.id !== id);
          const nextVisible = buildGradingReviewQueue(next.filter(s => s.assignment_id === open), assignmentView);
          setActiveIdx(index => Math.min(index, Math.max(0, nextVisible.length - 1)));
          return next;
        });
        setSaved(prev => { const next = new Set(prev); next.delete(id); return next; });
      }, andNext ? 500 : 700);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Rubric grade could not be saved. Please try again.');
    } finally {
      setSaving(null);
    }
  }

  // ── Derived state ────────────────────────────────────────────────────────

  const rooms = useMemo(() => {
    const named = new Map<string, string>();
    for (const s of submissions) if (s.assignments?.class_id) named.set(s.assignments.class_id, classNameFromJoin(s.assignments.classes) ?? 'Class');
    for (const s of cbtSessions) if (s.cbt_exams?.class_id) named.set(s.cbt_exams.class_id, classNameFromJoin(s.cbt_exams.classes) ?? 'Class');
    return [...named].sort((a, b) => a[1].localeCompare(b[1]));
  }, [submissions, cbtSessions]);

  const paperNames = useMemo(
    () => Object.fromEntries(cbtSessions.filter((s) => s.exam_id === examOpen?.id).map((s) => [s.id, s.portal_users?.full_name ?? 'Learner'])),
    [cbtSessions, examOpen?.id],
  );

  if (!mayGrade) return null;

  const here = (id?: string | null) => !room || id === room;
  const piles = pilesOf([
    ...submissions.filter((s) => here(s.assignments?.class_id)).map((s) => ({
      key: s.assignment_id, assignmentId: s.assignment_id, kind: formatAssignmentKind(s.assignments?.assignment_type), title: s.assignments?.title ?? 'Assignment',
      where: classNameFromJoin(s.assignments?.classes) ?? s.assignments?.school_name ?? '', at: s.submitted_at,
    })),
    ...cbtSessions.filter((s) => here(s.cbt_exams?.class_id)).map((s) => ({
      key: s.exam_id, examId: s.exam_id, kind: 'Exam', title: s.cbt_exams?.title ?? 'Exam', where: classNameFromJoin(s.cbt_exams?.classes) ?? s.cbt_exams?.school_name ?? '',
      at: s.end_time, href: `/dashboard/cbt/${s.exam_id}/sessions/${s.id}/grade`,
    })),
    ...(room ? [] : writtenAttempts).map((s) => ({
      key: s.exam_id, kind: 'Written exam', title: s.exam?.title ?? 'Written exam', where: s.exam?.courses?.title ?? '', at: s.submitted_at, href: `/dashboard/exams/${s.exam_id}/attempts/${s.id}`,
    })),
  ]);
  const total = piles.reduce((sum, pile) => sum + pile.count, 0);
  const opened = submissions.filter((s) => s.assignment_id === open);
  const reviewSubmissions = buildGradingReviewQueue(opened, assignmentView);
  const aiReadyCount = opened.filter((item) => item.ai_suggested_grade != null).length;
  const manualCount = opened.length - aiReadyCount;
  const sub = reviewSubmissions[activeIdx] ?? null;
  const broken = Object.values(sourceErrors).some(Boolean);
  const start = (id: string | null) => { setOpen(id); setActiveIdx(0); setAssignmentView('priority'); };

  if (examOpen) {
    return (
      <ClassPaperMarking key={examOpen.id} examId={examOpen.id} title={examOpen.title} where={examOpen.where} names={paperNames}
        onClose={(changed) => { setExamOpen(null); if (changed) void loadAll(); }} />
    );
  }

  return (
    <div className="space-y-4">
        {/* ── Error ───────────────────────────────────────────────────────── */}
        {error && (
          <div className="flex items-start gap-3 rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 py-3">
            <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-rose-600 dark:text-rose-400">Notice</p>
              <p className="text-[11px] text-rose-600/80 dark:text-rose-400/80 mt-0.5">{error}</p>
            </div>
            <button onClick={() => void loadAll()} className="text-[10px] font-black uppercase tracking-widest text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 shrink-0">
              Retry
            </button>
          </div>
        )}

        {/* ── Loading ──────────────────────────────────────────────────────── */}
        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 gap-4">
            <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
            <p className="text-sm text-muted-foreground">Loading submissions…</p>
          </div>
        ) : (
          <>
            {!opened.length && room && (
              <Link href={`/dashboard/classes/${room}?operation=assessment&marks=1`} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline">Enter exercise book marks for this class</Link>
            )}
            {!opened.length && broken && <QueueUnavailable label="Some of your marking" onRetry={() => void loadAll()} />}
            {!opened.length && !broken && !piles.length && (
              <div className="space-y-3 rounded-2xl border border-dashed border-border bg-card px-5 py-14 text-center">
                <CheckCircleIcon className="mx-auto h-10 w-10 text-emerald-700 dark:text-emerald-400" />
                <p className="text-lg font-bold">{room ? 'Nothing to mark in this class' : 'Everything is marked'}</p>
                {room
                  ? <button type="button" onClick={() => setRoom('')} className="min-h-11 text-sm font-semibold text-primary">Show all my classes</button>
                  : <Link href={learnerReportHref('write')} className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground">Write reports</Link>}
              </div>
            )}
            {!opened.length && piles.length > 0 && (
              <section aria-label="Work to mark" className="overflow-hidden rounded-2xl border border-border bg-card">
                <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <div>
                    <h2 className="text-lg font-bold">{total} {total === 1 ? 'paper' : 'papers'} to mark</h2>
                    <p className="text-sm text-muted-foreground">The longest wait is first. Each one opens at the next learner.</p>
                  </div>
                  {(rooms.length > 1 || room) && (
                    <select aria-label="Class" value={room} onChange={(event) => setRoom(event.target.value)} className="min-h-11 rounded-xl border border-border bg-background px-3 text-base sm:max-w-64 sm:text-sm">
                      <option value="">All my classes</option>
                      {rooms.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                    </select>
                  )}
                </div>
                <ul className="divide-y divide-border border-t border-border">
                  {piles.map((pile) => {
                    const go = 'inline-flex min-h-11 w-full shrink-0 items-center justify-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground sm:w-auto';
                    return (
                      <li key={pile.key} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                        <div className="min-w-0">
                          <p className="break-words font-bold">{pile.title}</p>
                          <p className="break-words text-sm text-muted-foreground">{[pile.kind, pile.where, pile.since && `waiting since ${new Date(pile.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`].filter(Boolean).join(' · ')}</p>
                        </div>
                        {pile.examId
                          ? <button type="button" onClick={() => setExamOpen({ id: pile.examId!, title: pile.title, where: pile.where })} className={go}>Mark {pile.count}</button>
                          : pile.href
                          ? <Link href={pile.href} className={go}>Mark {pile.count}</Link>
                          : <button type="button" onClick={() => start(pile.assignmentId ?? null)} className={go}>Mark {pile.count}</button>}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            {opened.length > 0 && (
                <div className="space-y-4">
                  <button type="button" onClick={() => start(null)} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary"><ArrowLeftIcon className="h-4 w-4" /> All work to mark</button>
                  {aiReadyCount > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {([
                        { value: 'priority', label: 'All', count: submissions.length },
                        { value: 'manual', label: 'Manual', count: manualCount },
                        { value: 'ai_ready', label: 'AI Suggested', count: aiReadyCount },
                      ] as const).map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => { setAssignmentView(option.value); setActiveIdx(0); }}
                          className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${assignmentView === option.value
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'}`}
                        >
                          {option.value === 'ai_ready' && <SparklesIcon className="h-3 w-3" />}
                          {option.label} ({option.count})
                        </button>
                      ))}
                    </div>
                  )}

                  {reviewSubmissions.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border bg-card py-16 text-center">
                      <CheckCircleIcon className="mx-auto mb-3 h-10 w-10 text-emerald-600 dark:text-emerald-400" />
                      <p className="font-black text-foreground">No submissions in this review lane</p>
                      <button type="button" onClick={() => { setAssignmentView('priority'); setActiveIdx(0); }} className="mt-2 text-xs font-bold text-primary hover:underline">
                        Return to priority review
                      </button>
                    </div>
                  ) : (
                  <div className="flex gap-5 items-start">

                  {/* Sidebar queue list (xl+) */}
                  <QueueSidebar
                    submissions={reviewSubmissions}
                    activeIdx={activeIdx}
                    saved={saved}
                    onSelect={setActiveIdx}
                  />

                  {/* Main grading panel */}
                  <div className="flex-1 min-w-0 space-y-4">

                    {/* Queue progress bar + navigation */}
                    <div className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
                      <button
                        disabled={activeIdx <= 0}
                        onClick={() => setActiveIdx(i => Math.max(0, i - 1))}
                        className="rounded-lg border border-border bg-background p-2 text-muted-foreground hover:text-foreground disabled:opacity-30 transition-all"
                      >
                        <ArrowLeftIcon className="w-4 h-4" />
                      </button>

                      <div className="flex-1 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                            Submission {activeIdx + 1} of {reviewSubmissions.length}
                          </span>
                          <span className="text-[10px] font-bold text-muted-foreground">
                            {reviewSubmissions.length - activeIdx - 1} remaining
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full rounded-full bg-amber-500 transition-all duration-500"
                            style={{ width: `${((activeIdx + 1) / reviewSubmissions.length) * 100}%` }}
                          />
                        </div>
                      </div>

                      <button
                        disabled={activeIdx >= reviewSubmissions.length - 1}
                        onClick={() => setActiveIdx(i => Math.min(reviewSubmissions.length - 1, i + 1))}
                        className="rounded-lg border border-border bg-background p-2 text-muted-foreground hover:text-foreground disabled:opacity-30 transition-all"
                      >
                        <ArrowRightIcon className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Current submission card */}
                    {sub && (() => {
                      const assignment = sub.assignments;
                      const maxPts = assignment?.max_points ?? 100;
                      const rubric = Array.isArray(assignment?.metadata?.rubric) ? assignment.metadata.rubric : [];
                      const className = classNameFromJoin(assignment?.classes);
                      const gradingMode = sub.grading_mode || assignment?.grading_mode || null;
                      const isSaving = saving === sub.id;
                      const isSaved = saved.has(sub.id);
                      const scoreValue = Number(grade[sub.id]);
                      const canGrade = grade[sub.id] !== '' && Number.isFinite(scoreValue) && scoreValue >= 0 && scoreValue <= maxPts;
                      const isRubric = rubric.length > 0;
                      const activeRubricScores = rubricScores[sub.id] ?? {};
                      const rubricResult = isRubric
                        ? gradeAssignmentRubric(rubric, activeRubricScores, maxPts)
                        : null;

                      return (
                        <div className={`rounded-2xl border overflow-hidden transition-all ${
                          isSaved ? 'border-emerald-500/40 shadow-emerald-500/10 shadow-lg' : 'border-primary/25 shadow-primary/5 shadow-lg'
                        }`}>

                          {/* Saved flash */}
                          {isSaved && (
                            <div className="flex items-center gap-2 bg-emerald-700 px-5 py-2.5 text-white text-xs font-black">
                              <CheckCircleIcon className="w-4 h-4" />
                              Grade saved successfully — moving to next…
                            </div>
                          )}

                          {/* ── Context header (school / class / term / status) ── */}
                          <div className="border-b border-border bg-card/50 px-5 py-4 space-y-3">
                            {/* Student identity */}
                            <div className="flex items-center gap-3">
                              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-primary/25 to-primary/5 border border-primary/20 flex items-center justify-center text-primary font-black text-sm shrink-0">
                                {initials(sub.portal_users?.full_name)}
                              </div>
                              <div className="min-w-0">
                                <p className="font-black text-foreground text-sm">{sub.portal_users?.full_name ?? 'Unknown Student'}</p>
                                <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                                  {sub.submitted_at ? `Submitted ${fmtDate(sub.submitted_at)}` : ''}
                                </p>
                              </div>
                            </div>

                            <p className="break-words text-sm text-muted-foreground">
                              {[formatAssignmentKind(assignment?.assignment_type), sub.portal_users?.section_class, courseTitleFromJoin(assignment?.courses)].filter(Boolean).join(' · ')}
                            </p>
                          </div>

                          {/* ── Submission content ─────────────────────────── */}
                          <div className="px-5 pt-5 pb-0">
                            <GradingAssessmentView
                              assignmentTitle={assignment?.title ?? 'Assignment'}
                              description={assignment?.description}
                              instructions={assignment?.instructions}
                              rubric={rubric}
                              gradingMode={gradingMode}
                              maxPoints={maxPts}
                              className={className}
                              termLabel={scope?.term_label ?? null}
                              status={sub.status}
                              submissionText={sub.submission_text}
                              fileUrl={sub.file_url}
                              aiSuggestedGrade={sub.ai_suggested_grade}
                              aiSuggestedFeedback={sub.ai_suggested_feedback}
                              existingFeedback={sub.feedback}
                            />
                          </div>

                          {/* ── Grading panel ──────────────────────────────── */}
                          <div className="px-5 pb-5 pt-4 border-t border-border mt-5 bg-background/40 space-y-4">
                            <div className="flex items-center justify-between flex-wrap gap-2">
                              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                                Evaluation & Score
                              </p>
                              {sub.ai_suggested_grade != null && (
                                <button
                                  onClick={() => {
                                    setGrade(g => ({ ...g, [sub.id]: String(sub.ai_suggested_grade) }));
                                    setFeedback(f => ({ ...f, [sub.id]: sub.ai_suggested_feedback ?? '' }));
                                  }}
                                  className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                                >
                                  <SparklesIcon className="w-3.5 h-3.5" />
                                  Pre-fill AI score ({sub.ai_suggested_grade}/{maxPts})
                                </button>
                              )}
                            </div>

                            <div className={`grid grid-cols-1 gap-3 ${isRubric ? '' : 'sm:grid-cols-[13rem_1fr]'}`}>
                              {isRubric ? (
                                <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 space-y-3">
                                  <div className="flex items-center justify-between gap-3">
                                    <div>
                                      <p className="text-xs font-black text-foreground">Score each rubric criterion</p>
                                      <p className="mt-0.5 text-[10px] text-muted-foreground">The final mark is normalized to {maxPts} points and stored with the criterion evidence.</p>
                                    </div>
                                    <span className="shrink-0 text-xs font-black text-amber-700 dark:text-amber-300">
                                      {rubricResult && !rubricResult.error ? `${rubricResult.grade}/${maxPts}` : 'Incomplete'}
                                    </span>
                                  </div>
                                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                    {rubric.map((criterion, index) => {
                                      const halfRubric = Math.round((criterion.maxPoints / 2) * 2) / 2;
                                      return (
                                      <div key={`${criterion.criterion}-${index}`} className="rounded-lg border border-border bg-background/70 p-3 space-y-2">
                                        <div className="flex items-start justify-between gap-2">
                                          <span className="text-xs font-bold text-foreground">{criterion.criterion}</span>
                                          <span className="shrink-0 text-[10px] font-bold text-muted-foreground">/{criterion.maxPoints}</span>
                                        </div>
                                        {criterion.description && <span className="block text-[10px] text-muted-foreground">{criterion.description}</span>}
                                        <div className="flex flex-wrap gap-1">
                                          {[
                                            { label: '0', value: '0' },
                                            ...(criterion.maxPoints >= 2 ? [{ label: `${halfRubric}`, value: String(halfRubric) }] : []),
                                            { label: `Full (${criterion.maxPoints})`, value: String(criterion.maxPoints) },
                                          ].map((chip) => (
                                            <button
                                              key={chip.label}
                                              type="button"
                                              onClick={() => setRubricScores(current => ({
                                                ...current,
                                                [sub.id]: { ...(current[sub.id] ?? {}), [index]: chip.value },
                                              }))}
                                              className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                                                activeRubricScores[index] === chip.value
                                                  ? 'border-emerald-700 bg-emerald-700 text-white'
                                                  : 'border-border bg-card text-foreground hover:bg-muted'
                                              }`}
                                            >
                                              {chip.label}
                                            </button>
                                          ))}
                                        </div>
                                        <input
                                          type="number"
                                          min={0}
                                          max={criterion.maxPoints}
                                          value={activeRubricScores[index] ?? ''}
                                          onChange={(event) => setRubricScores(current => ({
                                            ...current,
                                            [sub.id]: { ...(current[sub.id] ?? {}), [index]: event.target.value },
                                          }))}
                                          aria-label={`${criterion.criterion} score out of ${criterion.maxPoints}`}
                                          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-bold text-foreground focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                                          placeholder={`0 – ${criterion.maxPoints}`}
                                        />
                                      </div>
                                      );
                                    })}
                                  </div>
                                  {rubricResult?.error && <p className="text-xs text-amber-700 dark:text-amber-300">Complete every criterion to save the rubric.</p>}
                                </div>
                              ) : <div className="space-y-2">
                                <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                                  Score out of {maxPts}
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  max={maxPts}
                                  value={grade[sub.id] ?? ''}
                                  onChange={e => setGrade(g => ({ ...g, [sub.id]: e.target.value }))}
                                  className="w-full rounded-xl border border-border bg-background px-4 py-3 text-sm font-bold text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                                  placeholder={`0 – ${maxPts}`}
                                />
                                {/* 1-tap quick score chips */}
                                <div className="flex flex-wrap gap-1">
                                  {[
                                    { label: 'Full', pct: 1 },
                                    { label: '85%', pct: 0.85 },
                                    { label: '75%', pct: 0.75 },
                                    { label: '50%', pct: 0.5 },
                                    { label: '0', pct: 0 },
                                  ].map((preset) => {
                                    const val = String(Math.round(maxPts * preset.pct));
                                    return (
                                      <button
                                        key={preset.label}
                                        type="button"
                                        onClick={() => setGrade(g => ({ ...g, [sub.id]: val }))}
                                        className={`rounded-lg border px-2 py-1 text-[10px] font-bold transition-colors ${
                                          grade[sub.id] === val
                                            ? 'border-emerald-700 bg-emerald-700 text-white'
                                            : 'border-border bg-card text-foreground hover:bg-muted'
                                        }`}
                                      >
                                        {preset.label === 'Full' ? `Full (${val})` : preset.label === '0' ? '0' : val}
                                      </button>
                                    );
                                  })}
                                </div>
                                {!canGrade && grade[sub.id] != null && grade[sub.id] !== '' && (
                                  <p className="mt-1 text-[10px] text-rose-600 dark:text-rose-400">Enter a score from 0 to {maxPts}.</p>
                                )}
                              </div>}
                              <div className="space-y-1.5">
                                <label className="block text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                                  Teacher Feedback (optional)
                                </label>
                                <div className="flex flex-wrap gap-1">
                                  {[
                                    'Excellent work!',
                                    'Good effort — check minor details.',
                                    'Please add more explanation.',
                                    'Review the lesson notes and retry.',
                                  ].map((chip) => (
                                    <button
                                      key={chip}
                                      type="button"
                                      onClick={() => setFeedback(f => ({
                                        ...f,
                                        [sub.id]: f[sub.id]?.trim() ? `${f[sub.id].trim()} ${chip}` : chip,
                                      }))}
                                      className="rounded-lg border border-border bg-muted/40 hover:bg-muted px-2 py-1 text-[10px] font-semibold text-foreground transition-colors"
                                    >
                                      + {chip}
                                    </button>
                                  ))}
                                </div>
                                <textarea
                                  rows={3}
                                  value={feedback[sub.id] ?? ''}
                                  onChange={e => setFeedback(f => ({ ...f, [sub.id]: e.target.value }))}
                                  className="w-full rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 resize-none"
                                  placeholder="What was done well, what needs improvement, next steps for the student…"
                                />
                              </div>
                            </div>

                            {/* Action buttons — clearly ordered */}
                            <div className="flex flex-col gap-2 sm:flex-row">
                              {/* Primary: Accept AI (only when AI score exists) */}
                              {sub.ai_suggested_grade != null && (
                                <button
                                  onClick={() => void doGrade(sub.id, 'accept_ai')}
                                  disabled={isSaving}
                                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 text-xs font-black text-white hover:bg-emerald-800 disabled:opacity-40 transition-colors shadow-sm shadow-emerald-500/20"
                                >
                                  <StarIcon className="w-4 h-4" />
                                  {isSaving ? 'Saving…' : `Accept AI · ${sub.ai_suggested_grade}/${maxPts}`}
                                </button>
                              )}
                              {isRubric ? (
                                <>
                                  <button
                                    onClick={() => void doRubricGrade(sub.id, rubric, maxPts, false)}
                                    disabled={Boolean(rubricResult?.error) || isSaving}
                                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-xs font-black uppercase tracking-widest text-primary-foreground hover:opacity-90 disabled:opacity-40 transition-all shadow-sm shadow-primary/20"
                                  >
                                    {isSaving ? 'Saving…' : 'Save Rubric'}
                                  </button>
                                  <button
                                    onClick={() => void doRubricGrade(sub.id, rubric, maxPts, true)}
                                    disabled={Boolean(rubricResult?.error) || isSaving}
                                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-5 py-3 text-xs font-black uppercase tracking-widest text-primary hover:bg-primary/20 disabled:opacity-40 transition-all"
                                  >
                                    Save Rubric & Next <ArrowRightIcon className="w-4 h-4" />
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    onClick={() => void doGrade(sub.id, 'override', false)}
                                    disabled={!canGrade || isSaving}
                                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-xs font-black uppercase tracking-widest text-primary-foreground hover:opacity-90 disabled:opacity-40 transition-all shadow-sm shadow-primary/20"
                                  >
                                    {isSaving ? 'Saving…' : 'Save Score'}
                                  </button>
                                  <button
                                    onClick={() => void doGrade(sub.id, 'override', true)}
                                    disabled={!canGrade || isSaving}
                                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-5 py-3 text-xs font-black uppercase tracking-widest text-primary hover:bg-primary/20 disabled:opacity-40 transition-all"
                                  >
                                    Save & Next <ArrowRightIcon className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                            </div>

                            <p className="text-[10px] text-muted-foreground text-center">
                              Grades are saved immediately and update the student's gradebook record in real time.
                            </p>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                  </div>
                  )}
                </div>
            )}
          </>
        )}
    </div>
  );
}
