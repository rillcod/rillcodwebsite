'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { call, LineQuestion } from '@/components/lab/BuildWithAI';
import { markAnswers, questionsFor, type BuildLanguage } from '@/lib/lab/build-with-ai';

const MAIN = 'min-h-12 w-full rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50';

/**
 * A small hint, then two short questions about the learner's own code. The questions are made from the
 * code itself, so they cost nothing and always work. Before handing in, only the questions come up.
 */
export function CodeHelp({ why, language, code, output, about, seed, staff, onRead, onClose }: { why: 'hint' | 'hand-in'; language: BuildLanguage; code: string; output: string; about: string; seed: string; staff: boolean; onRead: (says: string) => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [stuck, setStuck] = useState('');
  const [hint, setHint] = useState('');
  const [left, setLeft] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const [at, setAt] = useState(0);
  const [wrong, setWrong] = useState<number | null>(null);
  const [missed, setMissed] = useState<number[]>([]);
  const questions = useMemo(() => questionsFor(code, language, seed).slice(0, 2), [code, language, seed]);
  const question = questions[at];
  useEffect(() => { const dialog = box.current; dialog?.showModal(); return () => dialog?.close(); }, []);

  const ask = async (event: FormEvent) => {
    event.preventDefault(); setAsking(true); setNote('');
    try {
      const data = await call<{ hint: string; left: number | null }>('/api/lab/ai', { step: 'hint', language, code: code.slice(0, 6000), output: output.slice(-600), about: about.slice(0, 500), stuck });
      setHint(data.hint); setLeft(data.left);
    } catch (error) { setNote((error as Error).message); } finally { setAsking(false); }
  };
  const pick = (option: number) => {
    const answers: number[] = []; answers[at] = option;
    if (!markAnswers(code, language, seed, answers)[at]) { setWrong(option); setMissed((old) => (old.includes(at) ? old : [...old, at])); return; }
    setWrong(null); setAt(at + 1);
    if (at + 1 === questions.length) onRead(`Questions about this code: ${questions.length - missed.length} of ${questions.length} right the first time.`);
  };

  const handingIn = why === 'hand-in';
  return (
    <dialog ref={box} aria-labelledby="help-title" onClose={onClose} className="m-auto max-h-[92dvh] w-[min(34rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl border border-border bg-card p-0 text-foreground backdrop:bg-black/60">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-card px-5 py-3">
        <h2 id="help-title" className="text-lg font-bold">{handingIn ? 'Do you understand your code?' : 'A small hint'}</h2>
        <button type="button" onClick={() => box.current?.close()} className="min-h-11 px-2 text-sm font-semibold text-primary">Close</button>
      </div>
      <div className="space-y-4 p-5">
        {!handingIn && !hint && (
          <form onSubmit={(event) => void ask(event)} className="space-y-4">
            <label className="block text-sm font-semibold">What are you stuck on? You can leave this empty.
              <input value={stuck} onChange={(event) => setStuck(event.target.value)} maxLength={200} placeholder="The score does not go up" className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-base font-normal text-foreground placeholder:text-muted-foreground/70" />
            </label>
            <button type="submit" disabled={asking} className={MAIN}>{asking ? 'Reading your code…' : 'Give me a hint'}</button>
            <p className="text-sm text-muted-foreground">You get a hint, not the answer. Do not type names, phone numbers or passwords.</p>
          </form>
        )}
        {note && <p role="alert" className="text-sm font-semibold text-destructive">{note}</p>}
        {hint && <div role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4"><p className="break-words text-base">{hint}</p>{left != null && <p className="mt-2 text-sm text-muted-foreground">{left === 0 ? 'No hints left today.' : `${left} ${left === 1 ? 'hint' : 'hints'} left today.`}</p>}</div>}
        {(handingIn || hint) && question && (
          <>
            <p className="text-sm text-muted-foreground">{handingIn ? 'Answer these about your own code. Then it goes to your teacher.' : 'Now check that you understand your own code.'}</p>
            <LineQuestion question={question} at={at} of={questions.length} staff={staff} wrong={wrong} onPick={pick} />
          </>
        )}
        {!handingIn && hint && !question && <><p className="text-base font-semibold">{questions.length ? 'Well done. You can read your own code.' : 'Try the hint in your code.'}</p><button type="button" onClick={() => box.current?.close()} className={MAIN}>Back to my code</button></>}
      </div>
    </dialog>
  );
}
