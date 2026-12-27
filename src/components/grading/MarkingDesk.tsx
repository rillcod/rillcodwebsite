'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { ArrowLeftIcon, CheckCircleIcon, ChevronLeftIcon, ChevronRightIcon, ExclamationTriangleIcon } from '@/lib/icons';
import { ClassPaperMarking } from '@/components/grading/ClassPaperMarking';
import { MarkOneWork, firstDraft, type MarkDraft } from '@/components/grading/MarkOneWork';
import { learnerReportHref } from '@/components/reports/LearnerReportFlowStrip';
import { fetchJsonWithTimeout } from '@/lib/async-timeout';
import { roleHasCapability } from '@/lib/auth/capabilities';
import { learnerSubmissionState, staffSubmissionLabel } from '@/lib/assignments/learner-state';
import { buildGradingReviewQueue, pilesOf, type GradingReviewFilter } from '@/lib/grading-review-queue';

// ─── Types ────────────────────────────────────────────────────────────────────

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
  attachments?: unknown;
  answers?: unknown;
  ai_suggested_grade: number | null;
  ai_suggested_feedback?: string | null;
  grading_details?: { rubric_scores?: Array<{ criterionIndex: number; earned: number }> } | null;
  portal_users?: { full_name: string; email: string; section_class?: string | null };
  assignments?: {
    title: string;
    max_points: number;
    assignment_type?: string | null;
    class_id?: string | null;
    school_name?: string | null;
    description?: string | null;
    instructions?: string | null;
    questions?: any[] | null;
    metadata?: { rubric?: Array<{ criterion: string; description?: string; maxPoints: number }> } | null;
    classes?: { id?: string; name?: string } | { id?: string; name?: string }[] | null;
  };
}

/** Handed in and not marked yet. */
const waits = (row: { status?: string | null }) => learnerSubmissionState(row.status) === 'review';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function classNameFromJoin(classes: unknown): string | null {
  if (!classes) return null;
  const row = Array.isArray(classes) ? classes[0] : classes;
  return (row as { name?: string } | null)?.name ?? null;
}

const MAX_QUEUE_PAGES = 100;

async function fetchAllAssignmentQueue(url: string) {
  const rows: Submission[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;

  for (let page = 0; page < MAX_QUEUE_PAGES; page += 1) {
    const pageUrl = new URL(url, window.location.origin);
    if (cursor) pageUrl.searchParams.set('cursor', cursor);
    const result = await fetchJsonWithTimeout(
      `${pageUrl.pathname}${pageUrl.search}`,
      { data: [], error: 'Assignment submissions timed out.' },
      'grading-assignments',
    ) as { data?: Submission[]; error?: string; nextCursor?: string | null };
    if (result.error) return { data: [] as Submission[], error: result.error };
    rows.push(...(result.data ?? []));
    if (!result.nextCursor) return { data: rows };
    if (seen.has(result.nextCursor)) {
      return { data: [] as Submission[], error: 'Assignment queue pagination repeated a page.' };
    }
    seen.add(result.nextCursor);
    cursor = result.nextCursor;
  }

  return { data: [] as Submission[], error: 'Assignment queue is too large to load safely. Apply a class or term filter.' };
}

async function fetchAllOffsetQueue<T>(url: string, label: string, timeoutMessage: string) {
  const rows: T[] = [];
  const pageSize = 200;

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
    };
    if (result.error) return { data: [] as T[], error: result.error };
    const pageRows = result.data ?? [];
    rows.push(...pageRows);
    if (!result.pagination?.has_more) return { data: rows };
    if (pageRows.length === 0) {
      return { data: [] as T[], error: `${label} stopped before the complete queue was loaded.` };
    }
  }

  return { data: [] as T[], error: `${label} is too large to load safely. Apply a class or term filter.` };
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function formatAssignmentKind(kind?: string | null): string {
  if (!kind) return 'Assignment';
  const k = kind.toLowerCase();
  if (k === 'homework') return 'Home practice';
  if (k === 'project') return 'Project';
  if (k === 'quiz') return 'Quiz';
  if (k === 'coding') return 'Coding';
  if (k === 'exam') return 'Exam';
  if (k === 'presentation') return 'Presentation';
  return kind.charAt(0).toUpperCase() + kind.slice(1);
}

function QueueUnavailable({ label, onRetry }: { label: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-5 py-16 text-center">
      <ExclamationTriangleIcon className="h-10 w-10 text-rose-600 dark:text-rose-400" />
      <div>
        <p className="font-bold text-foreground">{label} did not open</p>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">Your internet may be slow. Nothing is lost.</p>
      </div>
      <button type="button" onClick={onRetry} className="min-h-11 rounded-xl border border-rose-500/30 bg-card px-5 text-sm font-bold text-foreground">
        Try again
      </button>
    </div>
  );
}

// ─── The desk ─────────────────────────────────────────────────────────────────

/** Everything one person still has to mark, from every term: exams, projects and assignments in one list. */
export function MarkingDesk({ classId = '', assignmentId = '', submissionId = '' }: {
  classId?: string;
  /** Opens on this work, and on this learner, marked or not. */
  assignmentId?: string;
  submissionId?: string;
}) {
  const { profile } = useAuth();
  const [open, setOpen] = useState<string | null>(assignmentId || null);
  const [chosen, setChosen] = useState<string | null>(submissionId || null);
  const [examOpen, setExamOpen] = useState<{ id: string; title: string; where: string } | null>(null);
  const [room, setRoom] = useState(classId);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [cbtSessions, setCbtSessions] = useState<CbtQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, MarkDraft>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ id: string; line: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const [show, setShow] = useState<GradingReviewFilter>('priority');

  const mayGrade = roleHasCapability(profile?.role, 'grade');

  /** One piece of work opens with everybody's papers, so a saved mark can be looked at or changed. */
  const loadWork = useCallback(async (id: string) => {
    const result = await fetchAllAssignmentQueue(`/api/grading/submissions?status=all&all_sessions=1&assignment_id=${encodeURIComponent(id)}`);
    if (result.error) return result.error;
    setSubmissions((current) => [...current.filter((row) => row.assignment_id !== id), ...result.data]);
    return null;
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [work, exams] = await Promise.all([
      fetchAllAssignmentQueue('/api/grading/submissions?status=actionable&all_sessions=1'),
      fetchAllOffsetQueue<CbtQueueItem>('/api/grading/cbt-sessions?all_sessions=1', 'Exam papers', 'Exam papers took too long to open.'),
    ]);
    const problems = [work.error, exams.error].filter(Boolean);
    setSubmissions(work.data ?? []);
    setCbtSessions(exams.data ?? []);
    if (assignmentId) {
      const problem = await loadWork(assignmentId);
      if (problem) problems.push(problem);
    }
    setBroken(problems.length > 0);
    if (problems.length) setError(problems.join(' '));
    setLoading(false);
  }, [assignmentId, loadWork]);

  useEffect(() => { if (mayGrade) void loadAll(); }, [mayGrade, loadAll]);

  const rooms = useMemo(() => {
    const named = new Map<string, string>();
    for (const s of submissions) if (waits(s) && s.assignments?.class_id) named.set(s.assignments.class_id, classNameFromJoin(s.assignments.classes) ?? 'Class');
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
    ...submissions.filter((s) => waits(s) && here(s.assignments?.class_id)).map((s) => ({
      key: s.assignment_id, assignmentId: s.assignment_id, kind: formatAssignmentKind(s.assignments?.assignment_type), title: s.assignments?.title ?? 'Assignment',
      where: classNameFromJoin(s.assignments?.classes) ?? s.assignments?.school_name ?? '', at: s.submitted_at,
    })),
    ...cbtSessions.filter((s) => here(s.cbt_exams?.class_id)).map((s) => ({
      key: s.exam_id, examId: s.exam_id, kind: 'Exam', title: s.cbt_exams?.title ?? 'Exam', where: classNameFromJoin(s.cbt_exams?.classes) ?? s.cbt_exams?.school_name ?? '',
      at: s.end_time, href: `/dashboard/cbt/${s.exam_id}/sessions/${s.id}/grade`,
    })),
  ]);
  const total = piles.reduce((sum, pile) => sum + pile.count, 0);

  // The open work: papers still waiting first, then everyone else by name.
  const papers = submissions.filter((s) => s.assignment_id === open);
  const waiting = papers.filter(waits);
  const queue = buildGradingReviewQueue(waiting, show);
  const others = papers.filter((s) => !waits(s)).sort((a, b) => (a.portal_users?.full_name ?? '').localeCompare(b.portal_users?.full_name ?? ''));
  const list = [...queue, ...others];
  const sub = papers.find((s) => s.id === chosen) ?? queue[0] ?? null;
  const at = sub ? list.findIndex((s) => s.id === sub.id) : -1;
  const next = sub ? queue.find((s, i) => s.id !== sub.id && i > queue.findIndex((row) => row.id === sub.id)) ?? queue.find((s) => s.id !== sub.id) : undefined;
  const aiReady = waiting.filter((s) => s.ai_suggested_grade != null).length;
  const work = papers[0]?.assignments;

  function start(id: string | null) {
    setOpen(id);
    setChosen(null);
    setSaved(null);
    setError(null);
    setShow('priority');
    if (id) void loadWork(id).then((problem) => { if (problem) setError(problem); });
  }

  async function save(row: Submission, body: Record<string, unknown>) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/grading/submissions/${row.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, expected_version: row.version }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Someone else saved this paper first, so the newer copy is shown.
        if (res.status === 409) await loadWork(row.assignment_id);
        throw new Error(json.error || 'The mark was not saved. Please try again.');
      }
      const feedback = body.action === 'accept_ai' ? row.ai_suggested_feedback ?? null : (body.feedback as string | null);
      setSubmissions((current) => current.map((item) => (item.id === row.id ? {
        ...item, feedback, grade: json.data?.grade ?? null, status: json.data?.status ?? item.status, version: json.data?.version ?? item.version + 1,
        grading_details: body.rubric_scores
          ? { rubric_scores: Object.entries(body.rubric_scores as Record<string, string>).map(([index, earned]) => ({ criterionIndex: Number(index), earned: Number(earned) })) }
          : null,
      } : item)));
      setDrafts(({ [row.id]: _done, ...rest }) => rest);
      const name = row.portal_users?.full_name ?? 'Learner';
      setSaved({ id: row.id, line: json.data?.status === 'returned_for_revision' ? `Sent back to ${name} to correct.` : `Saved: ${name}, ${json.data?.grade} out of ${row.assignments?.max_points ?? 100}.` });
      setChosen(next?.id ?? null);
      window.scrollTo({ top: 0 });
    } catch (cause) {
      setError(cause instanceof TypeError ? 'The mark was not saved. Check your internet and try again.' : (cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function askAi(row: Submission): Promise<string | null> {
    const failed = 'AI could not read this one. Please mark it yourself.';
    try {
      const res = await fetch(`/api/assignments/${row.assignment_id}/ai-grade`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ submission_id: row.id }),
      });
      const json = await res.json().catch(() => ({}));
      const result = json.results?.[0];
      if (!res.ok || result?.status !== 'suggested') return failed;
      setSubmissions((current) => current.map((item) => (item.id === row.id
        ? { ...item, status: 'pending_review', ai_suggested_grade: result.score, ai_suggested_feedback: result.feedback ?? null, version: result.version ?? item.version } : item)));
      setChosen(row.id);
      return null;
    } catch {
      return failed;
    }
  }

  if (examOpen) {
    return (
      <ClassPaperMarking key={examOpen.id} examId={examOpen.id} title={examOpen.title} where={examOpen.where} names={paperNames}
        onClose={(changed) => { setExamOpen(null); if (changed) void loadAll(); }} />
    );
  }

  if (loading) {
    return (
      <div role="status" className="flex flex-col items-center justify-center gap-4 py-24">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        <p className="text-sm text-muted-foreground">Opening the work…</p>
      </div>
    );
  }

  const problem = error && (
    <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-sm text-foreground">
      <span className="flex min-w-0 items-start gap-2 py-1"><ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" /> {error}</span>
      {broken && <button type="button" onClick={() => void loadAll()} className="min-h-11 shrink-0 font-semibold text-primary">Try again</button>}
    </div>
  );

  if (open) {
    const draft = sub ? drafts[sub.id] ?? firstDraft(sub) : null;
    const arrow = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-foreground disabled:opacity-40';
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-x-6">
          <button type="button" onClick={() => start(null)} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary"><ArrowLeftIcon className="h-4 w-4" /> All work to mark</button>
          <Link href={`/dashboard/${work?.assignment_type === 'project' ? 'projects' : 'assignments'}/${open}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary">Open the {work?.assignment_type === 'project' ? 'project' : 'assignment'}</Link>
        </div>
        {work && (
          <div>
            <h2 className="break-words text-xl font-bold">{work.title}</h2>
            <p className="text-sm text-muted-foreground">{[formatAssignmentKind(work.assignment_type), classNameFromJoin(work.classes) ?? work.school_name, waiting.length ? `${waiting.length} to mark` : 'all marked'].filter(Boolean).join(' · ')}</p>
          </div>
        )}
        {problem}
        {saved && (
          <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 pl-4 pr-2 text-sm font-semibold text-foreground">
            <span className="flex min-w-0 items-center gap-2 py-2"><CheckCircleIcon className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" /> {saved.line}</span>
            <button type="button" onClick={() => { setChosen(saved.id); setSaved(null); }} className="min-h-11 shrink-0 px-2 text-primary">Change it</button>
          </div>
        )}
        {aiReady > 0 && (
          <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
            {([['priority', 'All', waiting.length], ['manual', 'You mark', waiting.length - aiReady], ['ai_ready', 'AI suggests a mark', aiReady]] as const).map(([value, label, count]) => (
              <button key={value} type="button" aria-pressed={show === value} onClick={() => { setShow(value); setChosen(null); }}
                className={`min-h-11 rounded-xl border px-4 text-sm font-semibold ${show === value ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card text-foreground'}`}>{label} ({count})</button>
            ))}
          </div>
        )}
        {list.length > 0 && (
          <div className="flex items-center gap-2">
            <button type="button" aria-label="The learner before" disabled={at <= 0} onClick={() => setChosen(list[at - 1].id)} className={arrow}><ChevronLeftIcon className="h-5 w-5" /></button>
            <select aria-label="Learner" value={sub?.id ?? ''} onChange={(event) => setChosen(event.target.value || null)} className="min-h-11 min-w-0 flex-1 rounded-xl border border-border bg-background px-3 text-base font-semibold sm:max-w-md">
              {!sub && <option value="">Choose a learner</option>}
              {queue.length > 0 && <optgroup label="To mark">{queue.map((s) => <option key={s.id} value={s.id}>{s.portal_users?.full_name ?? 'Learner'}</option>)}</optgroup>}
              {others.length > 0 && <optgroup label="Finished">{others.map((s) => <option key={s.id} value={s.id}>{s.portal_users?.full_name ?? 'Learner'} · {s.grade != null ? `${s.grade} out of ${s.assignments?.max_points ?? 100}` : staffSubmissionLabel(s.status)}</option>)}</optgroup>}
            </select>
            <button type="button" aria-label="The next learner" disabled={at < 0 || at >= list.length - 1} onClick={() => setChosen(list[at + 1].id)} className={arrow}><ChevronRightIcon className="h-5 w-5" /></button>
          </div>
        )}
        {sub && draft && (
          <>
            <p className="text-sm text-muted-foreground">
              {[staffSubmissionLabel(sub.status), sub.portal_users?.section_class, sub.submitted_at && `handed in ${new Date(sub.submitted_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}`].filter(Boolean).join(' · ')}
            </p>
            <MarkOneWork key={sub.id} sub={sub} draft={draft} saving={saving} more={!!next}
              onChange={(part) => setDrafts((current) => ({ ...current, [sub.id]: { ...(current[sub.id] ?? firstDraft(sub)), ...part } }))}
              onSave={(body) => void save(sub, body)} onAskAi={() => askAi(sub)} />
          </>
        )}
        {!sub && (
          <div className="space-y-3 rounded-2xl border border-dashed border-border bg-card px-5 py-12 text-center">
            {papers.length > 0 && <CheckCircleIcon className="mx-auto h-10 w-10 text-emerald-700 dark:text-emerald-400" />}
            <p className="text-lg font-bold">{papers.length ? (waiting.length ? 'Nothing in this list' : 'All of this work is marked') : 'No one has handed this in yet'}</p>
            {waiting.length > 0
              ? <button type="button" onClick={() => setShow('priority')} className="min-h-11 text-sm font-semibold text-primary">Show all</button>
              : <button type="button" onClick={() => start(null)} className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground">{total ? `Mark the next work (${total} left)` : 'All work to mark'}</button>}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {problem}
      {room && <Link href={`/dashboard/classes/${room}?operation=assessment&marks=1`} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline">Enter exercise book marks for this class</Link>}
      {broken && <QueueUnavailable label="Some of your marking" onRetry={() => void loadAll()} />}
      {!broken && !piles.length && (
        <div className="space-y-3 rounded-2xl border border-dashed border-border bg-card px-5 py-14 text-center">
          <CheckCircleIcon className="mx-auto h-10 w-10 text-emerald-700 dark:text-emerald-400" />
          <p className="text-lg font-bold">{room ? 'Nothing to mark in this class' : 'Everything is marked'}</p>
          {room
            ? <button type="button" onClick={() => setRoom('')} className="min-h-11 text-sm font-semibold text-primary">Show all my classes</button>
            : <Link href={learnerReportHref('write')} className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground">Write reports</Link>}
        </div>
      )}
      {piles.length > 0 && (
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
    </div>
  );
}
