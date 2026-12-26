'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeftIcon, SparklesIcon } from '@/lib/icons';
import CbtMarkdown from '@/components/cbt/CbtMarkdown';
import { parseEssayAnswer } from '@/lib/cbt/essay-attachments';
import { isOnlyHeading, isVagueGuide } from '@/lib/cbt/question-check';
import {
  leftBlank, markError, marksToSave, questionsToMark, quickMarks, shownMark,
  type MarkingPaper, type MarkingQuestion, type TypedMarks,
} from '@/lib/cbt/class-marking';

const AT_ONCE = 4;

async function readJson(res: Response) {
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || 'That did not work. Please try again.');
  return json;
}

/** A few at a time, so a class of 40 is quick and the server is not flooded. */
async function inTurns<T>(items: T[], work: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
  }));
}

/** One exam, one question at a time, every learner's answer on the same page. */
export function ClassPaperMarking({ examId, title, where, names, onClose }: {
  examId: string;
  title: string;
  where: string;
  names: Record<string, string>;
  onClose: (changed: boolean) => void;
}) {
  const [questions, setQuestions] = useState<MarkingQuestion[]>([]);
  const [papers, setPapers] = useState<MarkingPaper[]>([]);
  const [typed, setTyped] = useState<TypedMarks>({});
  const [suggested, setSuggested] = useState<Set<string>>(new Set());
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [changed, setChanged] = useState(false);
  const [leavingOut, setLeavingOut] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [exam, sittings] = await Promise.all([
        fetch(`/api/cbt/exams/${examId}`, { cache: 'no-store' }).then(readJson),
        fetch(`/api/cbt/sessions?exam_id=${examId}`, { cache: 'no-store' }).then(readJson),
      ]);
      setQuestions(questionsToMark(exam.data?.cbt_questions ?? []));
      setPapers((sittings.data ?? [])
        .filter((row: any) => row.needs_grading === true && names[row.id])
        .map((row: any) => ({
          id: row.id, name: names[row.id], answers: row.answers ?? {},
          manual_scores: row.manual_scores ?? {}, grading_version: Number(row.grading_version ?? 1),
        }))
        .sort((a: MarkingPaper, b: MarkingPaper) => a.name.localeCompare(b.name)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The papers could not be opened.');
    } finally {
      setLoading(false);
    }
  }, [examId, names]);

  useEffect(() => { void load(); }, [load]);

  const question = questions[step];
  const max = Number(question?.points ?? 0);
  const written = useMemo(() => (question ? papers.filter((paper) => !leftBlank(paper, question.id)) : []), [papers, question]);
  const blank = useMemo(() => (question ? papers.filter((paper) => leftBlank(paper, question.id)) : []), [papers, question]);
  const toMark = question ? papers.filter((paper) => !shownMark(paper, question.id, typed).trim()).length : 0;
  const last = step >= questions.length - 1;

  const type = (paperId: string, value: string) => {
    setTyped((prev) => ({ ...prev, [paperId]: { ...prev[paperId], [question.id]: value } }));
    setSuggested((prev) => { const next = new Set(prev); next.delete(`${paperId}:${question.id}`); return next; });
  };

  async function save(): Promise<boolean> {
    if (!question) return false;
    if (papers.some((paper) => markError(shownMark(paper, question.id, typed), max))) {
      setError('One mark is too high or is not a number. Look for the red box.');
      return false;
    }
    const jobs = papers.flatMap((paper) => {
      const marks = marksToSave(paper, question, typed);
      return marks ? [{ paper, marks }] : [];
    });
    const failed: string[] = [];
    let done = 0;
    setError('');
    await inTurns(jobs, async ({ paper, marks }) => {
      try {
        const json = await fetch(`/api/cbt/sessions/${paper.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ manual_scores: marks, expected_version: paper.grading_version }),
        }).then(readJson);
        const version = Number(json.data?.grading_version ?? paper.grading_version + 1);
        setPapers((prev) => prev.map((row) => row.id === paper.id ? { ...row, manual_scores: marks, grading_version: version } : row));
        setChanged(true);
      } catch {
        failed.push(paper.name);
      }
      done += 1;
      setBusy(`Saving: ${done} of ${jobs.length}`);
    });
    if (failed.length) {
      setError(`Not saved for ${failed.join(', ')}. The marks are still here. Press save again; if it keeps failing, close this and open it again.`);
      return false;
    }
    return true;
  }

  async function saveAndGo() {
    setBusy('Saving');
    const ok = await save();
    setBusy('');
    if (!ok) return;
    if (last) onClose(true);
    else { setStep(step + 1); setLeavingOut(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  }

  async function suggest() {
    const need = written.filter((paper) => !shownMark(paper, question.id, typed).trim());
    let done = 0;
    let missed = 0;
    setError('');
    setBusy('Reading the answers');
    await inTurns(need, async (paper) => {
      try {
        const json = await fetch('/api/ai/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'cbt-grading', topic: title,
            questions: [{ id: question.id, text: question.question_text, type: question.question_type, points: max, correct_answer: question.correct_answer }],
            studentAnswers: { [question.id]: paper.answers[question.id] },
          }),
        }).then(readJson);
        const mark = Number(json.data?.scores?.[question.id]);
        if (!Number.isFinite(mark)) throw new Error('no mark');
        const value = String(Math.max(0, Math.min(max, Math.round(mark))));
        setTyped((prev) => prev[paper.id]?.[question.id] ? prev : { ...prev, [paper.id]: { ...prev[paper.id], [question.id]: value } });
        setSuggested((prev) => new Set(prev).add(`${paper.id}:${question.id}`));
      } catch {
        missed += 1;
      }
      done += 1;
      setBusy(`Read ${done} of ${need.length}`);
    });
    setBusy('');
    if (missed) setError(`${missed} ${missed === 1 ? 'answer' : 'answers'} could not be read. Mark ${missed === 1 ? 'it' : 'them'} yourself or try again.`);
  }

  async function leaveOut() {
    setBusy('Taking the question out');
    setError('');
    try {
      await fetch(`/api/cbt/exams/${examId}/regrade`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          corrections: [{ question_id: question.id, key_policy: { mode: 'exclude', note: 'Not a real question' } }],
          reason: 'Teacher left this question out while marking',
        }),
      }).then(readJson);
      setChanged(true);
      setLeavingOut(false);
      if (questions.length === 1) onClose(true);
      else { setStep(Math.min(step, questions.length - 2)); await load(); }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The question could not be taken out.');
    } finally {
      setBusy('');
    }
  }

  const back = (
    <button type="button" disabled={Boolean(busy)} onClick={() => onClose(changed)} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary disabled:opacity-50">
      <ArrowLeftIcon className="h-4 w-4" /> All work to mark
    </button>
  );

  if (loading) return <div className="space-y-4">{back}<p className="py-16 text-center text-sm text-muted-foreground">Opening the papers…</p></div>;
  if (!question || !papers.length) {
    return (
      <div className="space-y-4">
        {back}
        <div role={error ? 'alert' : undefined} className="space-y-3 rounded-2xl border border-border bg-card px-5 py-12 text-center">
          <p className="font-bold">{error || 'Nothing is left to mark in this exam.'}</p>
          {error && <button type="button" onClick={() => void load()} className="min-h-11 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground">Try again</button>}
        </div>
      </div>
    );
  }

  const heading = isOnlyHeading(question);

  return (
    <div className="space-y-4">
      {back}
      <div className="rounded-2xl border border-border bg-card p-4 sm:p-6">
        <p className="break-words text-sm text-muted-foreground">{[title, where].filter(Boolean).join(' · ')}</p>
        <h2 className="mt-1 text-lg font-bold">Written question {step + 1} of {questions.length} <span className="font-normal text-muted-foreground">({max} marks)</span></h2>
        <CbtMarkdown text={String(question.question_text ?? '')} className="mt-3 text-base text-foreground" />
        {!isVagueGuide(question.correct_answer) && (
          <details className="mt-3 rounded-xl border border-border px-4 py-1">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">What a good answer has</summary>
            <CbtMarkdown text={String(question.correct_answer)} className="pb-3 text-sm text-foreground" />
          </details>
        )}
        {heading && <p className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">This looks like an instruction, not a question. Learners could not answer it. You can take it out so nobody loses {max} marks.</p>}
        {leavingOut ? (
          <div className="mt-3 flex flex-col gap-2 rounded-xl border border-border p-3 sm:flex-row sm:items-center">
            <p className="flex-1 text-sm">Take this question out for the whole class? Every score is worked out again without its {max} marks.</p>
            <button type="button" disabled={Boolean(busy)} onClick={() => void leaveOut()} className="min-h-11 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50">Yes, take it out</button>
            <button type="button" disabled={Boolean(busy)} onClick={() => setLeavingOut(false)} className="min-h-11 rounded-xl border border-border px-4 text-sm font-bold">Keep it</button>
          </div>
        ) : (
          <button type="button" disabled={Boolean(busy)} onClick={() => setLeavingOut(true)} className="mt-2 min-h-11 text-sm font-semibold text-primary disabled:opacity-50">Take this question out</button>
        )}
      </div>

      {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">{error}</p>}

      {written.length > 0 && toMark > 0 && !heading && (
        <button type="button" disabled={Boolean(busy)} onClick={() => void suggest()} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-bold disabled:opacity-50 sm:w-auto">
          <SparklesIcon className="h-4 w-4" /> Suggest marks for me to check
        </button>
      )}

      <ul className="space-y-3">
        {[...written, ...blank].map((paper) => {
          const answer = parseEssayAnswer(paper.answers?.[question.id] as string);
          const value = shownMark(paper, question.id, typed);
          const wrong = markError(value, max);
          const empty = leftBlank(paper, question.id);
          return (
            <li key={paper.id} className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 break-words font-bold">{paper.name}</p>
                <Link href={`/dashboard/cbt/${examId}/sessions/${paper.id}/grade`} className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-primary">Whole paper</Link>
              </div>
              {empty
                ? <p className="text-sm text-muted-foreground">Nothing was written.</p>
                : <p className="whitespace-pre-wrap break-words text-base">{answer.text}</p>}
              {answer.attachments.map((file) => (
                <a key={file.url} href={file.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary underline">Open {file.name}</a>
              ))}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {quickMarks(max).map((mark) => (
                  <button key={mark} type="button" aria-label={`${mark} marks for ${paper.name}`} aria-pressed={value === String(mark)} onClick={() => type(paper.id, String(mark))}
                    className={`min-h-11 min-w-11 rounded-xl border px-3 text-sm font-bold ${value === String(mark) ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background'}`}>{mark}</button>
                ))}
                <label className="flex items-center gap-2 text-sm">
                  <input aria-label={`Mark for ${paper.name}`} inputMode="decimal" value={value} onChange={(event) => type(paper.id, event.target.value.replace(/[^\d.]/g, ''))}
                    className={`min-h-11 w-16 rounded-xl border bg-background text-center text-base font-bold ${wrong ? 'border-rose-500' : 'border-border'}`} />
                  of {max}
                </label>
                {suggested.has(`${paper.id}:${question.id}`) && <span className="text-sm text-muted-foreground">Suggested. Please check.</span>}
                {wrong && <span className="text-sm text-rose-700 dark:text-rose-300">{wrong}</span>}
              </div>
            </li>
          );
        })}
      </ul>

      <div className="sticky bottom-20 z-10 flex flex-col gap-2 rounded-2xl border border-border bg-card p-3 shadow-lg sm:flex-row sm:items-center md:bottom-4">
        <p aria-live="polite" className="flex-1 text-sm text-muted-foreground">{busy || (toMark ? `${toMark} still to mark. You can save now and finish later.` : 'All marked for this question.')}</p>
        <div className="flex gap-2">
          {step > 0 && <button type="button" disabled={Boolean(busy)} onClick={() => { setStep(step - 1); setLeavingOut(false); }} className="min-h-11 rounded-xl border border-border px-4 text-sm font-bold disabled:opacity-50">Back</button>}
          <button type="button" disabled={Boolean(busy)} onClick={() => void saveAndGo()} className="min-h-11 flex-1 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground disabled:opacity-50">
            {last ? 'Save and finish' : 'Save and next question'}
          </button>
        </div>
      </div>
    </div>
  );
}
