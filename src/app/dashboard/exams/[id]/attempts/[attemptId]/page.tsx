'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ArrowLeftIcon, CheckCircleIcon, ClockIcon, ExclamationTriangleIcon } from '@/lib/icons';

type Question = {
  id: string;
  question_text: string;
  question_type: string | null;
  points: number | null;
  correct_answer: unknown;
};

type Attempt = {
  id: string;
  status: string | null;
  score: number | null;
  total_points: number | null;
  percentage: number | null;
  submitted_at: string | null;
  tab_switches: number | null;
  grading_version: number;
  moderation_status?: 'unreviewed' | 'reviewed' | 'approved' | 'returned' | null;
  grading_change_reason?: string | null;
  answers: Record<string, unknown>;
  grading: { manual_scores: Record<string, number>; feedback: string | null };
  questions: Question[];
  student: { full_name: string | null; email: string | null } | null;
  exam: { title?: string } | null;
};

const MANUAL_TYPES = new Set(['essay', 'short_answer', 'fill_in_blank', 'fill_blank', 'coding_blocks']);

export default function WrittenAttemptReviewPage() {
  const { id, attemptId } = useParams<{ id: string; attemptId: string }>();
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [scores, setScores] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState('');
  const [moderationStatus, setModerationStatus] = useState<NonNullable<Attempt['moderation_status']>>('unreviewed');
  const [changeReason, setChangeReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const response = await fetch(`/api/exams/${id}/attempts/${attemptId}`, { cache: 'no-store' });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(payload.error || 'Attempt could not be loaded.');
      setLoading(false);
      return;
    }
    const next = payload.data as Attempt;
    setAttempt(next);
    setScores(Object.fromEntries(Object.entries(next.grading?.manual_scores ?? {}).map(([questionId, score]) => [questionId, String(score)])));
    setFeedback(next.grading?.feedback ?? '');
    setModerationStatus(next.moderation_status ?? 'unreviewed');
    setChangeReason('');
    setError(null);
    setLoading(false);
  }, [attemptId, id]);

  useEffect(() => { void load(); }, [load]);

  const manualQuestions = useMemo(() => (
    attempt?.questions.filter(question => MANUAL_TYPES.has(String(question.question_type ?? '').toLowerCase())) ?? []
  ), [attempt]);
  const completedManual = manualQuestions.filter(question => scores[question.id] !== undefined && scores[question.id] !== '').length;
  const remainingManual = manualQuestions.length - completedManual;

  // Live score calculation as the teacher enters marks
  const { liveScore, liveTotal, livePct } = useMemo(() => {
    if (!attempt) return { liveScore: 0, liveTotal: 0, livePct: 0 };
    const savedManualTotal = Object.values(attempt.grading?.manual_scores ?? {}).reduce((sum, v) => sum + (Number(v) || 0), 0);
    const autoBaseScore = Math.max(0, Number(attempt.score ?? 0) - savedManualTotal);
    const draftManualTotal = manualQuestions.reduce((sum, q) => {
      const raw = scores[q.id];
      const num = raw !== undefined && raw !== '' ? Number(raw) : 0;
      return sum + (Number.isFinite(num) ? Math.max(0, Math.min(Number(q.points ?? 0), num)) : 0);
    }, 0);
    const total = Math.max(0, Number(attempt.total_points ?? 0));
    const current = autoBaseScore + draftManualTotal;
    const pct = total > 0 ? Math.round((current / total) * 1000) / 10 : 0;
    return { liveScore: current, liveTotal: total, livePct: pct };
  }, [attempt, manualQuestions, scores]);

  const markBlankAsZero = () => {
    setScores(prev => {
      const next = { ...prev };
      for (const q of manualQuestions) {
        const answerText = String(attempt?.answers?.[q.id] ?? '').trim();
        if (!answerText && (next[q.id] === undefined || next[q.id] === '')) {
          next[q.id] = '0';
        }
      }
      return next;
    });
  };

  const quickFeedbackPresets = [
    'Clear, accurate work.',
    'Well-structured explanation.',
    'Good attempt — show more working steps.',
    'Needs more detail on key points.',
    'Review this topic and try again.',
  ];

  const saveReview = async () => {
    setSaving(true);
    try {
      const numericScores = Object.fromEntries(Object.entries(scores)
        .filter(([, value]) => value !== '')
        .map(([questionId, value]) => [questionId, Number(value)]));
      const response = await fetch(`/api/exams/${id}/attempts/${attemptId}/grade`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scores: numericScores,
          feedback: feedback || null,
          expected_version: attempt?.grading_version,
          moderation_status: moderationStatus,
          ...(changeReason.trim() ? { change_reason: changeReason.trim() } : {}),
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Review could not be saved.');
      toast.success(payload.message || 'Review saved');
      await load();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : 'Review could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="flex min-h-[60vh] items-center justify-center mobile-page-root"><div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" /></div>;
  if (error || !attempt) return <div className="mx-auto max-w-lg p-5 text-center text-sm text-destructive mobile-page-root">{error || 'Attempt not found.'}</div>;

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6 pb-28 mobile-page-root">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link href={`/dashboard/exams/${id}`} className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground"><ArrowLeftIcon className="h-4 w-4" /> Back to Exam</Link>
          <h1 className="mt-2 text-xl sm:text-2xl font-black text-foreground">{attempt.exam?.title || 'Mark Written Exam'}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{attempt.student?.full_name || 'Student'} · {attempt.student?.email || 'No email'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={attempt.status === 'graded' ? 'default' : 'secondary'}>{attempt.status === 'graded' ? 'Marked' : 'Needs Marking'}</Badge>
          {attempt.moderation_status === 'approved' && <Badge variant="outline" className="border-emerald-300 text-emerald-700 dark:text-emerald-300">Verified</Badge>}
          {(attempt.tab_switches ?? 0) > 0 && <Badge variant="destructive">{attempt.tab_switches} tab switch{attempt.tab_switches === 1 ? '' : 'es'}</Badge>}
        </div>
      </div>

      {/* Live Score Summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card><CardContent className="p-3.5"><p className="text-[11px] font-bold uppercase text-muted-foreground">Live Score</p><p className="mt-1 text-xl font-black tabular-nums">{liveScore}/{liveTotal}</p></CardContent></Card>
        <Card><CardContent className="p-3.5"><p className="text-[11px] font-bold uppercase text-muted-foreground">Percentage</p><p className="mt-1 text-xl font-black tabular-nums">{livePct.toFixed(1)}%</p></CardContent></Card>
        <Card><CardContent className="p-3.5"><p className="text-[11px] font-bold uppercase text-muted-foreground">Marked</p><p className="mt-1 text-xl font-black tabular-nums">{completedManual}/{manualQuestions.length}</p></CardContent></Card>
        <Card><CardContent className="p-3.5"><p className="text-[11px] font-bold uppercase text-muted-foreground">Submitted</p><p className="mt-1 text-xs sm:text-sm font-bold">{attempt.submitted_at ? new Date(attempt.submitted_at).toLocaleString() : 'Not submitted'}</p></CardContent></Card>
      </div>

      {/* Fast Marking Helpers */}
      {manualQuestions.length > 0 && remainingManual > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-4 py-3 text-xs">
          <span className="font-bold text-foreground">
            {remainingManual} written response{remainingManual === 1 ? '' : 's'} left to mark
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={markBlankAsZero}
              className="rounded-xl border border-border bg-background hover:bg-muted px-3 py-1.5 font-bold text-foreground transition-colors"
            >
              Score Blank Answers 0
            </button>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {attempt.questions.map((question, index) => {
          const manual = MANUAL_TYPES.has(String(question.question_type ?? '').toLowerCase());
          const answer = attempt.answers?.[question.id];
          const maximum = Math.max(0, Number(question.points ?? 0));
          const halfMark = Math.round((maximum / 2) * 2) / 2;
          const currentVal = scores[question.id] ?? '';
          const modelAnswer = question.correct_answer != null && String(question.correct_answer).trim() !== '' ? String(question.correct_answer) : null;
          return (
            <Card key={question.id} className="border-border shadow-sm">
              <CardHeader className="flex-row items-start justify-between gap-3 space-y-0 p-4 pb-3">
                <div><p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Q{index + 1} · {String(question.question_type ?? 'question').replaceAll('_', ' ')}</p><CardTitle className="mt-1.5 text-base leading-relaxed">{question.question_text}</CardTitle></div>
                <Badge variant="outline">{maximum} marks</Badge>
              </CardHeader>
              <CardContent className="space-y-3 p-4 pt-0">
                <div className="rounded-xl bg-muted/60 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Student Answer</p>
                  <p className="mt-1.5 whitespace-pre-wrap text-sm text-foreground">{String(answer ?? 'No answer submitted')}</p>
                </div>

                {modelAnswer && (
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3 py-2.5 text-xs text-muted-foreground">
                    <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <span>
                      <strong className="text-foreground">{manual ? 'Model Answer / Marking Guide:' : 'Correct Answer:'}</strong> {modelAnswer}
                    </span>
                  </div>
                )}

                {manual && (
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor={`score-q-${question.id}`} className="text-xs font-bold text-foreground">
                        Marks Awarded (out of {maximum})
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[
                          { label: '0', value: '0' },
                          ...(maximum >= 2 ? [{ label: `Half (${halfMark})`, value: String(halfMark) }] : []),
                          { label: `Full (${maximum})`, value: String(maximum) },
                        ].map((chip) => (
                          <button
                            key={chip.label}
                            type="button"
                            onClick={() => setScores(prev => ({ ...prev, [question.id]: chip.value }))}
                            className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors ${
                              currentVal === chip.value
                                ? 'border-emerald-700 bg-emerald-700 text-white'
                                : 'border-border bg-background text-foreground hover:bg-muted'
                            }`}
                          >
                            {chip.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        id={`score-q-${question.id}`}
                        type="number"
                        min={0}
                        max={maximum}
                        step="0.5"
                        value={currentVal}
                        onChange={event => setScores(previous => ({ ...previous, [question.id]: event.target.value }))}
                        className="w-28 rounded-xl border border-input bg-background px-3 py-2 text-sm font-bold outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                        aria-label={`Score question ${index + 1} out of ${maximum}`}
                      />
                      <span className="text-sm font-semibold text-muted-foreground">/ {maximum}</span>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card className="border-border shadow-sm">
        <CardHeader className="pb-2"><CardTitle className="text-base font-black">Teacher Feedback</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {quickFeedbackPresets.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setFeedback(prev => (prev.trim() ? `${prev.trim()} ${preset}` : preset))}
                className="rounded-lg border border-border bg-muted/40 hover:bg-muted px-2.5 py-1 text-xs font-semibold text-foreground transition-colors"
              >
                + {preset}
              </button>
            ))}
          </div>
          <textarea value={feedback} onChange={event => setFeedback(event.target.value)} maxLength={5000} className="min-h-24 w-full rounded-xl border border-input bg-background p-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20" placeholder="Add brief, helpful feedback for the student (optional)…" />

          <details className="rounded-xl border border-border bg-muted/20 p-3">
            <summary className="cursor-pointer text-xs font-bold text-muted-foreground hover:text-foreground">
              Quality Review &amp; Audit Note (optional)
            </summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-bold text-foreground">
                Review state
                <select value={moderationStatus} onChange={event => setModerationStatus(event.target.value as NonNullable<Attempt['moderation_status']>)} className="mt-1.5 min-h-10 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20">
                  <option value="unreviewed">Marked — no second review</option>
                  <option value="reviewed">Reviewed</option>
                  <option value="approved" disabled={completedManual < manualQuestions.length}>Verified and approved</option>
                  <option value="returned">Needs correction</option>
                </select>
                <span className="mt-1 block text-[11px] font-normal text-muted-foreground">Optional quality control; normal marking remains available.</span>
              </label>
              <label className="text-xs font-bold text-foreground">
                Change note (staff only)
                <input value={changeReason} onChange={event => setChangeReason(event.target.value)} maxLength={500} className="mt-1.5 min-h-10 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20" placeholder={attempt.status === 'graded' ? 'Why this score is being updated' : 'Optional audit note'} />
              </label>
            </div>
          </details>

          {completedManual < manualQuestions.length && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
              <ClockIcon className="mt-0.5 h-4 w-4 shrink-0" /> You can save your progress now. The final result publishes once all {manualQuestions.length} written responses have a mark (including 0).
            </div>
          )}
          {manualQuestions.length === 0 && <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/50 p-3 text-xs text-muted-foreground"><ExclamationTriangleIcon className="mt-0.5 h-4 w-4" /> This paper has no manually graded questions.</div>}
        </CardContent>
      </Card>

      {/* Sticky Bottom Save Bar */}
      <div className="sticky bottom-3 z-30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl border border-border bg-card/95 backdrop-blur-xl px-4 py-3 shadow-xl">
        <div className="flex items-center justify-between sm:justify-start gap-3 text-xs">
          <span className="font-black text-foreground tabular-nums">{liveScore}/{liveTotal} ({livePct.toFixed(1)}%)</span>
          <span className="text-muted-foreground">· {completedManual}/{manualQuestions.length} marked</span>
        </div>
        <Button onClick={() => void saveReview()} disabled={saving || manualQuestions.length === 0} className="min-h-10 w-full sm:w-auto font-black">
          {saving ? 'Saving…' : completedManual === manualQuestions.length ? (attempt.status === 'graded' ? 'Save Mark Correction' : 'Complete Marking') : 'Save Progress'}
        </Button>
      </div>
    </div>
  );
}
