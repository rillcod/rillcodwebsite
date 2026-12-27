'use client';

import { useRef, useState } from 'react';
import { ArrowPathIcon, SparklesIcon } from '@/lib/icons';
import AIMarkdown from '@/components/ai/AIMarkdown';
import { HandedInWork } from '@/components/assignments/HandedInWork';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { gradeAssignmentAnswers, gradeAssignmentRubric } from '@/lib/assignments/grading';
import { answeredOnPaper, answersOf } from '@/lib/assignments/hand-in';
import { learnerSubmissionState } from '@/lib/assignments/learner-state';

type Criterion = { criterion: string; description?: string; maxPoints: number };
export type MarkDraft = { grade: string; feedback: string; rubric: Record<number, string> };

const CHIP = 'min-h-11 rounded-xl border px-3 text-sm font-semibold';
const PICKED = 'border-primary bg-primary text-primary-foreground';
const OPEN = 'border-border bg-card text-foreground hover:border-primary/50';
const FIELD = 'w-full rounded-xl border border-border bg-background px-4 py-3 text-base text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20';
const COMMENTS = ['Excellent work!', 'Good effort. Check the small details.', 'Please explain more.', 'Read the lesson again and retry.'];

/** What the answer key says. Nothing, when no question was answered on the screen. */
function answerKey(sub: any, max: number) {
  const questions = sub.assignments?.questions ?? [];
  if (!Object.values(answersOf(sub.answers)).some((value) => value.trim())) return null;
  const key = gradeAssignmentAnswers(questions, sub.answers ?? {}, max);
  return key && { ...key, needsReview: key.needsReview || answeredOnPaper(sub, questions.length) };
}

/** The marks a paper opens with: what is saved, or what the answer key gives when nothing is left for a person to judge. */
export function firstDraft(sub: any): MarkDraft {
  const max = sub.assignments?.max_points ?? 100;
  const key = answerKey(sub, max);
  const saved = sub.grading_details?.rubric_scores;
  const waiting = learnerSubmissionState(sub.status) === 'review';
  return {
    grade: sub.grade != null ? String(sub.grade) : waiting && key && !key.needsReview ? String(key.grade) : '',
    feedback: sub.feedback ?? '',
    rubric: Array.isArray(saved) ? Object.fromEntries(saved.map((row: any) => [row.criterionIndex, String(row.earned)])) : {},
  };
}

/** One learner's work beside the marks for it. The only place a teacher marks assignments. */
export function MarkOneWork({ sub, draft, onChange, saving, more, onSave, onAskAi }: {
  sub: any;
  draft: MarkDraft;
  onChange: (part: Partial<MarkDraft>) => void;
  saving: boolean;
  /** Someone else still waits after this one. */
  more: boolean;
  onSave: (body: Record<string, unknown>) => void;
  onAskAi: () => Promise<string | null>;
}) {
  const work = sub.assignments ?? {};
  const maxPts = Number(work.max_points ?? 100);
  const rubric: Criterion[] = Array.isArray(work.metadata?.rubric) ? work.metadata.rubric : [];
  const isRubric = rubric.length > 0;
  const key = answerKey(sub, maxPts);
  const rubricResult = isRubric ? gradeAssignmentRubric(rubric, draft.rubric, maxPts) : null;
  const score = Number(draft.grade);
  const typed = draft.grade.trim() !== '';
  const good = isRubric ? !rubricResult?.error : typed && Number.isFinite(score) && score >= 0 && score <= maxPts;
  const waiting = learnerSubmissionState(sub.status) === 'review';
  const brief = String(work.instructions || work.description || '').trim();
  const words = String(sub.submission_text ?? '').trim();
  const comment = useRef<HTMLTextAreaElement>(null);
  const [ask, setAsk] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);

  function sendBack() {
    if (!draft.feedback.trim()) {
      setAsk('Write what to correct first.');
      comment.current?.focus();
      return;
    }
    if (sub.grade != null && !window.confirm('This takes off the mark so the learner can correct the work. Send it back?')) return;
    onSave({ status: 'returned_for_revision', feedback: draft.feedback.trim() });
  }

  async function askAi() {
    setAiBusy(true);
    setAiNote(null);
    setAiNote(await onAskAi());
    setAiBusy(false);
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <section aria-label="The work" className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6">
        {brief && (
          <details className="rounded-xl border border-border">
            <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold text-primary">What they were asked to do</summary>
            <AIMarkdown content={brief} variant="compact" className="border-t border-border p-4 text-sm text-foreground" />
          </details>
        )}
        <HandedInWork work={sub} questions={work.questions} checked={key?.results} learner={sub.portal_users?.full_name} />
      </section>

      <section aria-label="Marks" className="space-y-5 rounded-2xl border border-border bg-card p-4 sm:p-5 lg:sticky lg:top-20">
        {waiting && sub.ai_suggested_grade != null && (
          <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-4">
            <p className="flex items-center gap-2 text-base font-bold"><SparklesIcon className="h-5 w-5 text-primary" /> AI suggests {sub.ai_suggested_grade} out of {maxPts}</p>
            {sub.ai_suggested_feedback && <AIMarkdown content={sub.ai_suggested_feedback} variant="compact" className="text-sm text-foreground" />}
            {!isRubric && (
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={saving} onClick={() => onSave({ action: 'accept_ai' })} className={PLAIN_BUTTON}>Agree and save</button>
                <button type="button" onClick={() => onChange({ grade: String(sub.ai_suggested_grade), feedback: sub.ai_suggested_feedback ?? '' })} className="min-h-11 px-2 text-sm font-semibold text-primary">Change it first</button>
              </div>
            )}
          </div>
        )}

        {isRubric ? (
          <div className="space-y-4">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-base font-bold">Marks</h2>
              <p className="text-base font-bold">{rubricResult && !rubricResult.error ? `${rubricResult.grade} out of ${maxPts}` : 'Fill each part'}</p>
            </div>
            {rubric.map((part, index) => {
              const full = Number(part.maxPoints);
              const choices = [...new Set([0, ...(full >= 2 ? [Math.round(full) / 2] : []), full])].map(String);
              const put = (value: string) => onChange({ rubric: { ...draft.rubric, [index]: value } });
              return (
                <div key={index} className="space-y-2 border-t border-border pt-3">
                  <p className="text-sm font-semibold">{part.criterion} <span className="whitespace-nowrap font-normal text-muted-foreground">(out of {full})</span></p>
                  {part.description && <p className="text-sm text-muted-foreground">{part.description}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    <input type="number" inputMode="decimal" min={0} max={full} step="any" value={draft.rubric[index] ?? ''} onChange={(event) => put(event.target.value)}
                      aria-label={`${part.criterion}, out of ${full}`} className="min-h-11 w-20 rounded-xl border border-border bg-background px-3 text-center text-base font-bold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20" />
                    {choices.map((value) => <button key={value} type="button" aria-pressed={draft.rubric[index] === value} onClick={() => put(value)} className={`${CHIP} min-w-11 ${draft.rubric[index] === value ? PICKED : OPEN}`}>{value}</button>)}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-3">
            <label className="flex items-center gap-3">
              <span className="text-base font-bold">Mark</span>
              <input type="number" inputMode="decimal" min={0} max={maxPts} step="any" value={draft.grade} onChange={(event) => onChange({ grade: event.target.value })}
                aria-label={`Mark out of ${maxPts}`} className="min-h-14 w-28 rounded-xl border border-border bg-background px-3 text-center text-2xl font-bold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20" />
              <span className="text-base text-muted-foreground">out of {maxPts}</span>
            </label>
            {typed && !good && <p role="alert" className="text-sm font-semibold text-rose-700 dark:text-rose-300">Enter a mark from 0 to {maxPts}.</p>}
            {key && (key.needsReview
              ? <p className="text-sm text-foreground">The answer key gives {key.earnedPoints} out of {key.possiblePoints} for the questions it can check. Mark the rest, then add them up.</p>
              : <p className="text-sm text-foreground">The answer key gives {key.grade} out of {maxPts}.</p>)}
            <div className="flex flex-wrap gap-2">
              {[...new Set([1, 0.85, 0.7, 0.5, 0].map((part) => String(Math.round(maxPts * part))))].map((value) => (
                <button key={value} type="button" aria-pressed={draft.grade === value} onClick={() => onChange({ grade: value })} className={`${CHIP} min-w-11 ${draft.grade === value ? PICKED : OPEN}`}>{value}</button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <label className="block space-y-2">
            <span className="text-base font-bold">Comment for the learner</span>
            <textarea ref={comment} rows={3} value={draft.feedback} onChange={(event) => { setAsk(null); onChange({ feedback: event.target.value }); }} placeholder="What went well, and what to do next" className={FIELD} />
          </label>
          {ask && <p role="alert" className="text-sm font-semibold text-rose-700 dark:text-rose-300">{ask}</p>}
          {!draft.feedback.trim() && (
            <div className="flex flex-wrap gap-2">
              {COMMENTS.map((line) => <button key={line} type="button" onClick={() => onChange({ feedback: line })} className={`${CHIP} ${OPEN} text-left`}>{line}</button>)}
            </div>
          )}
          {waiting && words && sub.ai_suggested_grade == null && (
            <button type="button" onClick={() => void askAi()} disabled={aiBusy} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary disabled:opacity-60">
              {aiBusy ? <ArrowPathIcon className="h-4 w-4 animate-spin" /> : <SparklesIcon className="h-4 w-4" />} {aiBusy ? 'AI is reading…' : 'Let AI suggest a mark'}
            </button>
          )}
          {aiNote && <p role="status" className="text-sm text-foreground">{aiNote}</p>}
        </div>

        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <button type="button" disabled={!good || saving} className={`${MAIN_BUTTON} min-h-12 w-full justify-center`}
            onClick={() => onSave(isRubric ? { rubric_scores: draft.rubric, feedback: draft.feedback.trim() || null } : { action: 'override', grade: score, feedback: draft.feedback.trim() || null })}>
            {saving ? 'Saving…' : more ? 'Save and next' : 'Save'}
          </button>
          {sub.submitted_at && !['returned_for_revision', 'moderated', 'published', 'missing', 'draft'].includes(sub.status) && (
            <button type="button" disabled={saving} onClick={sendBack} className={`${PLAIN_BUTTON} w-full justify-center`}>Send back to correct</button>
          )}
        </div>
      </section>
    </div>
  );
}
