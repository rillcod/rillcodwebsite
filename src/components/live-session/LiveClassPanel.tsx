'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { WeekStrip } from '@/components/classes/WeekStrip';
import { buildLessonSlidesHref } from '@/lib/curriculum/href';
import type { ClassQuestion, ReadyQuestion } from '@/lib/live-sessions/class-questions';

type LearnerQuestion = { id: string; user_id: string; body: string; answer: string | null; answered: boolean; upvotes: number | null; portal_users?: { full_name: string | null } | Array<{ full_name: string | null }> | null };
type Lesson = { lesson: { id: string; title: string } | null; slides: boolean; ready: ReadyQuestion[]; plan?: { id: string; week: number; session: number } };

const REFRESH_MS = 30_000;
const BUTTON = 'min-h-11 rounded-xl px-4 text-sm font-semibold disabled:opacity-50';
const MAIN = `${BUTTON} bg-primary text-primary-foreground`;
const SOFT = `${BUTTON} border border-border bg-background text-foreground`;
const FIELD = 'min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground placeholder:text-muted-foreground sm:text-sm';

async function send(url: string, method: string, body?: unknown) {
  const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : payload.error?.message || 'That did not save. Try again.');
  return payload;
}

/** The questions of a live class. It reloads by itself, and at once when someone in the room changes something. */
export function useClassQuestions(sessionId: string) {
  const [asked, setAsked] = useState<ClassQuestion[] | null>(null);
  const [fromLearners, setFromLearners] = useState<LearnerQuestion[]>([]);
  const [failed, setFailed] = useState(false);
  const turn = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const [polls, questions] = await Promise.all(['polls', 'questions'].map(async (part) => {
        const response = await fetch(`/api/live-sessions/${sessionId}/${part}`, { cache: 'no-store' });
        if (!response.ok) throw new Error(part);
        return (await response.json()).data ?? [];
      }));
      if (mine !== turn.current) return;
      setAsked(polls); setFromLearners(questions); setFailed(false);
    } catch { if (mine === turn.current) setFailed(true); }
  }, [sessionId]);
  useEffect(() => {
    void reload();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void reload(); }, REFRESH_MS);
    return () => { clearInterval(timer); turn.current += 1; };
  }, [reload]);
  return { asked, fromLearners, failed, reload };
}

export type ClassQuestions = ReturnType<typeof useClassQuestions>;

function Asked({ item, sessionId, canManage, live, changed }: { item: ClassQuestion; sessionId: string; canManage: boolean; live: boolean; changed: () => void }) {
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try { await work(); changed(); } catch (error) { toast.error((error as Error).message); } finally { setBusy(false); }
  };
  const answering = item.open && live && !canManage;
  const right = item.options.find((option) => option.correct);
  const gotIt = right && item.mine.length > 0 ? item.mine.includes(right.id) : null;
  return (
    <article className={`space-y-3 rounded-2xl border p-4 ${item.open && live ? 'border-primary/50 bg-primary/5' : 'border-border bg-card'}`}>
      <p className="break-words text-base font-bold leading-snug text-foreground">{item.question}</p>
      <div className="space-y-2">
        {item.options.map((option) => {
          const chosen = item.mine.includes(option.id);
          const share = option.count === null || !item.answers ? 0 : Math.round((option.count / item.answers) * 100);
          return (
            <button key={option.id} type="button" disabled={!answering || busy} aria-pressed={chosen}
              onClick={() => void act(() => send(`/api/live-sessions/${sessionId}/polls/${item.id}/responses`, 'POST', { optionIds: [option.id] }))}
              className={`relative flex min-h-12 w-full items-center justify-between gap-3 overflow-hidden rounded-xl border px-3 py-2 text-left text-sm text-foreground ${option.correct ? 'border-emerald-500 bg-emerald-500/10' : chosen ? 'border-primary bg-primary/10 font-semibold' : 'border-border bg-background'}`}>
              {option.count !== null && <span aria-hidden className="absolute inset-y-0 left-0 bg-primary/10" style={{ width: `${share}%` }} />}
              <span className="relative min-w-0 break-words">{option.text}{option.correct ? ' ✓' : ''}{chosen ? ' (your answer)' : ''}</span>
              {option.count !== null && <span className="relative shrink-0 text-xs font-semibold text-muted-foreground">{option.count}</span>}
            </button>
          );
        })}
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {gotIt !== null ? (gotIt ? 'Well done, you got it right.' : 'Not this time. The right answer is marked.')
          : answering ? (item.mine.length ? 'Answer sent. You can change it until the teacher shows the answer.' : 'Tap your answer.')
            : `${item.answers} ${item.answers === 1 ? 'person has' : 'people have'} answered.`}
      </p>
      {canManage && item.open && (
        <button type="button" disabled={busy} className={`${MAIN} w-full`} onClick={() => void act(() => send(`/api/live-sessions/${sessionId}/polls/${item.id}`, 'PATCH', { status: 'closed' }))}>
          {right ? 'Show the answer' : 'Stop and show the result'}
        </button>
      )}
    </article>
  );
}

function WriteOne({ ask, close }: { ask: (question: ReadyQuestion) => Promise<boolean>; close: () => void }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '', '']);
  const [right, setRight] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const filled = options.map((text, index) => ({ text: text.trim(), isCorrect: index === right })).filter((option) => option.text);
  const ready = question.trim().length >= 3 && filled.length >= 2;
  return (
    <form className="space-y-3 rounded-2xl border border-border bg-card p-4" onSubmit={async (event) => {
      event.preventDefault(); if (!ready || busy) return;
      setBusy(true); const sent = await ask({ question: question.trim(), options: filled }); setBusy(false);
      if (sent) close();
    }}>
      <input autoFocus aria-label="Your question" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Your question" className={FIELD} />
      <p className="text-sm text-muted-foreground">Write the choices. Tick the right one, if there is one.</p>
      {options.map((option, index) => (
        <div key={index} className="flex items-center gap-2">
          <input type="checkbox" aria-label={`Choice ${index + 1} is right`} checked={right === index} onChange={(event) => setRight(event.target.checked ? index : null)} className="h-5 w-5 shrink-0 accent-emerald-600" />
          <input aria-label={`Choice ${index + 1}`} value={option} onChange={(event) => setOptions((all) => all.map((text, at) => (at === index ? event.target.value : text)))} placeholder={`Choice ${index + 1}`} className={FIELD} />
        </div>
      ))}
      {options.length < 5 && <button type="button" onClick={() => setOptions((all) => [...all, ''])} className="min-h-11 text-sm font-semibold text-primary">Add a choice</button>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={close} className={SOFT}>Cancel</button>
        <button type="submit" disabled={!ready || busy} className={MAIN}>{busy ? 'Asking…' : 'Ask now'}</button>
      </div>
    </form>
  );
}

function LearnerQuestions({ items, sessionId, canManage, userId, live, changed }: { items: LearnerQuestion[]; sessionId: string; canManage: boolean; userId?: string; live: boolean; changed: () => void }) {
  const [text, setText] = useState('');
  const [answering, setAnswering] = useState<string | null>(null);
  const [answer, setAnswer] = useState('');
  const [voted, setVoted] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<unknown>, done?: () => void) => {
    if (busy) return;
    setBusy(true);
    try { await work(); done?.(); changed(); } catch (error) { toast.error((error as Error).message); } finally { setBusy(false); }
  };
  const url = `/api/live-sessions/${sessionId}/questions`;
  // What still needs an answer comes first.
  const sorted = [...items].sort((a, b) => Number(a.answered) - Number(b.answered) || (b.upvotes ?? 0) - (a.upvotes ?? 0));
  return (
    <div className="space-y-3">
      {live && !canManage && (
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); if (text.trim().length >= 3) void act(() => send(url, 'POST', { body: text.trim() }), () => setText('')); }}>
          <input aria-label="Ask your teacher" value={text} onChange={(event) => setText(event.target.value)} placeholder="Ask your teacher" className={FIELD} />
          <button type="submit" disabled={busy || text.trim().length < 3} className={MAIN}>Send</button>
        </form>
      )}
      {sorted.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">{canManage ? 'No learner has asked anything yet.' : 'No questions yet. Yours can be the first.'}</p>}
      {sorted.map((item) => {
        const person = Array.isArray(item.portal_users) ? item.portal_users[0] : item.portal_users;
        return (
          <article key={item.id} className="space-y-2 rounded-2xl border border-border bg-card p-3">
            <p className="text-xs font-semibold text-muted-foreground">{person?.full_name ?? 'Learner'}</p>
            <p className="break-words text-sm text-foreground">{item.body}</p>
            {item.answer && <p className="break-words rounded-xl bg-emerald-500/10 p-2 text-sm text-foreground"><strong>Answer:</strong> {item.answer}</p>}
            {answering === item.id ? (
              <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); if (answer.trim()) void act(() => send(`${url}/${item.id}`, 'PATCH', { action: 'answer', answer: answer.trim() }), () => { setAnswering(null); setAnswer(''); }); }}>
                <input autoFocus aria-label="Your answer" value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder="Your answer" className={FIELD} />
                <button type="submit" disabled={busy || !answer.trim()} className={MAIN}>Send</button>
              </form>
            ) : (
              <div className="flex flex-wrap items-center gap-x-4 text-sm font-semibold">
                {canManage && !item.answered && <button type="button" onClick={() => { setAnswering(item.id); setAnswer(''); }} className="min-h-11 text-primary">Write an answer</button>}
                {canManage && !item.answered && <button type="button" disabled={busy} onClick={() => void act(() => send(`${url}/${item.id}`, 'PATCH', { action: 'answer', answer: 'Answered in class.' }))} className="min-h-11 text-primary">Answered in class</button>}
                {!canManage && !item.answered && item.user_id !== userId && (
                  <button type="button" disabled={busy || voted.includes(item.id)} onClick={() => void act(() => send(`${url}/${item.id}`, 'PATCH', { action: 'upvote' }), () => setVoted((all) => [...all, item.id]))} className="min-h-11 text-primary disabled:text-muted-foreground">Me too{item.upvotes ? ` (${item.upvotes})` : ''}</button>
                )}
                {canManage && !!item.upvotes && <span className="text-xs text-muted-foreground">{item.upvotes} more want to know</span>}
                {(canManage || item.user_id === userId) && <button type="button" disabled={busy} onClick={() => { if (confirm('Remove this question?')) void act(() => send(`${url}/${item.id}`, 'DELETE')); }} className="min-h-11 text-muted-foreground">Remove</button>}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

/** Everything the class does together in a live lesson, in one place: inside the room, and on the list before and after it. */
export default function LiveClassPanel({ sessionId, canManage, userId, live, questions, onChanged }: {
  sessionId: string; canManage: boolean; userId?: string; live: boolean; questions: ClassQuestions; onChanged?: () => void;
}) {
  const { asked, fromLearners, failed, reload } = questions;
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [writing, setWriting] = useState(false);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    let left = false;
    fetch(`/api/live-sessions/${sessionId}/lesson`).then((response) => (response.ok ? response.json() : null))
      .then((payload) => { if (!left) setLesson(payload?.data ?? null); }).catch(() => {});
    return () => { left = true; };
  }, [sessionId]);

  const changed = () => { void reload(); onChanged?.(); };
  const ask = async (question: ReadyQuestion) => {
    setAsking(true);
    try {
      await send(`/api/live-sessions/${sessionId}/polls`, 'POST', { ...question, pollType: question.options.some((option) => option.isCorrect) ? 'quiz' : 'poll', askNow: true });
      changed();
      return true;
    } catch (error) { toast.error((error as Error).message); return false; } finally { setAsking(false); }
  };

  const done = new Set((asked ?? []).map((item) => item.question));
  const ready = (lesson?.ready ?? []).filter((item) => !done.has(item.question));
  const open = (asked ?? []).filter((item) => item.open);
  const closed = (asked ?? []).filter((item) => !item.open).reverse();
  return (
    <div className="space-y-6 text-foreground">
      {lesson?.lesson && (
        <div className="flex flex-wrap gap-2">
          <Link href={`/dashboard/lessons/${lesson.lesson.id}`} target="_blank" className={`${SOFT} inline-flex items-center`}>Open the lesson</Link>
          {lesson.slides && <Link href={buildLessonSlidesHref({ lessonId: lesson.lesson.id })} target="_blank" className={`${SOFT} inline-flex items-center`}>Open the slides</Link>}
        </div>
      )}
      {failed && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">The questions could not be loaded. <button type="button" onClick={() => void reload()} className="min-h-11 font-semibold text-primary">Try again</button></p>}

      <section aria-label="Questions for the class" className="space-y-3">
        <h3 className="text-sm font-bold">{canManage ? 'Ask the class' : 'From your teacher'}</h3>
        {open.map((item) => <Asked key={item.id} item={item} sessionId={sessionId} canManage={canManage} live={live} changed={changed} />)}
        {canManage && live && open.length === 0 && (
          <>
            {writing ? <WriteOne ask={ask} close={() => setWriting(false)} /> : (
              <>
                {ready.slice(0, 3).map((item) => (
                  <button key={item.question} type="button" disabled={asking} onClick={() => void ask(item)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3 text-left disabled:opacity-50">
                    <span className="min-w-0 break-words text-sm">{item.question}</span>
                    <span className="shrink-0 text-sm font-bold text-primary">Ask</span>
                  </button>
                ))}
                {ready.length > 0 && <p className="text-xs text-muted-foreground">From this week&apos;s practice cards.</p>}
                <button type="button" onClick={() => setWriting(true)} className={`${ready.length ? SOFT : MAIN} w-full`}>Write a question</button>
              </>
            )}
          </>
        )}
        {!canManage && open.length === 0 && live && <p className="text-sm text-muted-foreground">When your teacher asks something, it shows here.</p>}
        {canManage && !live && !closed.length && !open.length && <p className="text-sm text-muted-foreground">Start the class to ask questions.</p>}
        {closed.length > 0 && (
          <details open={!live || closed.length === 1} className="space-y-3">
            <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-muted-foreground">Asked before ({closed.length})</summary>
            <div className="space-y-3">{closed.map((item) => <Asked key={item.id} item={item} sessionId={sessionId} canManage={canManage} live={live} changed={changed} />)}</div>
          </details>
        )}
      </section>

      <section aria-label="Questions from learners" className="space-y-3 border-t border-border pt-5">
        <h3 className="text-sm font-bold">{canManage ? 'Learners ask' : 'Ask your teacher'}</h3>
        <LearnerQuestions items={fromLearners} sessionId={sessionId} canManage={canManage} userId={userId} live={live} changed={changed} />
      </section>
    </div>
  );
}
