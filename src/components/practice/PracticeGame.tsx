'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Quiz } from '@/lib/practice/code-questions';
import { buildRounds, ROUNDS, stepReached, type Round } from '@/lib/practice/game';
import type { Path } from '@/lib/practice/steps';
import type { PuzzleKind } from '@/lib/workbook/activities';

type Lesson = { topic: string; course: string; week: number; kind: PuzzleKind; points: string[]; page?: { quiz: Quiz } };
type Player = { learner: string; name: string; path: Path };
type Saved = { state: 'saving' | 'saved' | 'failed'; best?: number };

const REMEMBER = 'rillcod-practice-player';
const BIG = 'min-h-14 w-full touch-manipulation rounded-2xl px-6 text-lg font-bold disabled:opacity-50';

function speak(words: string) {
  try {
    window.speechSynthesis?.cancel();
    const say = new SpeechSynthesisUtterance(words.replace(/[^\p{L}\p{N}\s.,?!'’]/gu, ' '));
    say.rate = 0.85;
    say.lang = 'en-NG';
    window.speechSynthesis?.speak(say);
  } catch { /* A phone with no voice still shows the words. */ }
}
const remembered = () => { try { return localStorage.getItem(REMEMBER) ?? ''; } catch { return ''; } };
const remember = (key: string) => { try { if (key) localStorage.setItem(REMEMBER, key); else localStorage.removeItem(REMEMBER); } catch { /* private window */ } };

/** Listen, look, tap. Five questions, then stars. Nothing to sign in to. */
export function PracticeGame({ token }: { token: string }) {
  const url = `/api/practice/${encodeURIComponent(token)}`;
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [problem, setProblem] = useState('');
  const [player, setPlayer] = useState<Player | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [at, setAt] = useState(0);
  const [wrong, setWrong] = useState<number[]>([]);
  const [right, setRight] = useState(false);
  /** Which questions were right at the first tap. */
  const [first, setFirst] = useState<boolean[]>([]);
  const stars = first.filter(Boolean).length;
  const [saved, setSaved] = useState<Saved | null>(null);
  const moving = useRef<ReturnType<typeof setTimeout> | null>(null);

  const post = useCallback(async (body: unknown) => {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      return res.ok ? { data: json.data } : { error: String(json.error || 'Please try again.') };
    } catch {
      return { error: 'Check your internet and try again.' };
    }
  }, [url]);

  const load = useCallback(async () => {
    setProblem('');
    try {
      const res = await fetch(url, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) { setProblem(json.error); return; }
      const key = remembered();
      const known = key ? await post({ learner: key }) : null;
      if (known?.data) setPlayer({ learner: key, ...known.data });
      setLesson(json.data);
    } catch {
      setProblem('Check your internet and try again.');
    }
  }, [post, url]);
  useEffect(() => {
    void load();
    return () => { if (moving.current) clearTimeout(moving.current); window.speechSynthesis?.cancel(); };
  }, [load]);

  const findMe = async () => {
    setBusy(true);
    const { data, error } = await post({ name: typed });
    setBusy(false);
    setProblem(error ?? '');
    if (data) { remember(data.learner); setPlayer(data); }
  };
  const start = () => {
    if (!lesson || !player) return;
    const next = buildRounds(lesson, player.path, Date.now());
    setRounds(next); setAt(0); setWrong([]); setRight(false); setFirst([]); setSaved(null);
    speak(next[0].say);
  };
  const save = async (list: boolean[]) => {
    if (!player) return;
    setSaved({ state: 'saving' });
    const { data } = await post({ learner: player.learner, stars: list.filter(Boolean).length, step: stepReached(rounds, list) });
    setSaved(data ? { state: 'saved', best: data.best } : { state: 'failed' });
  };
  const tap = (index: number) => {
    if (right || wrong.includes(index)) return;
    const round = rounds[at];
    if (index !== round.answer) { setWrong((list) => [...list, index]); speak('Try again'); return; }
    const list = [...first, !wrong.length];
    setRight(true); setFirst(list); speak('Well done');
    moving.current = setTimeout(() => {
      setRight(false); setWrong([]); setAt(at + 1);
      if (at + 1 < rounds.length) speak(rounds[at + 1].say);
      else { speak(`You have ${list.filter(Boolean).length} stars`); void save(list); }
    }, 1200);
  };

  const shell = (body: React.ReactNode) => (
    <main className="flex min-h-dvh flex-col items-center bg-background px-4 py-6 text-foreground">
      <div className="flex w-full max-w-md flex-1 flex-col gap-5">{body}</div>
    </main>
  );
  if (!lesson) {
    return shell(problem
      ? <div role="alert" className="my-auto space-y-4 text-center"><p className="text-lg font-semibold">{problem}</p><button type="button" onClick={() => void load()} className={`${BIG} bg-primary text-primary-foreground`}>Try again</button></div>
      : <p role="status" className="my-auto text-center text-lg">Getting your practice ready…</p>);
  }

  if (!player) {
    return shell(
      <form className="my-auto space-y-5" onSubmit={(event) => { event.preventDefault(); void findMe(); }}>
        <div className="text-center"><p aria-hidden className="text-6xl">🤖</p><h1 className="mt-2 text-2xl font-black">Home practice</h1><p className="mt-1 break-words text-muted-foreground">{lesson.topic}</p></div>
        <label className="block text-lg font-bold">Type the child’s name
          <input value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" autoCapitalize="words" maxLength={80} placeholder="First name and surname"
            className="mt-2 block min-h-14 w-full rounded-2xl border-2 border-border bg-card px-4 text-lg font-normal text-foreground" />
        </label>
        {problem && <p role="alert" className="font-semibold text-rose-700 dark:text-rose-300">{problem}</p>}
        <button type="submit" disabled={busy || typed.trim().length < 2} className={`${BIG} bg-primary text-primary-foreground`}>{busy ? 'Looking…' : 'Next'}</button>
        <p className="text-center text-sm text-muted-foreground">No password. It takes about three minutes.</p>
      </form>,
    );
  }

  const round = rounds[at];
  if (!rounds.length || !round) {
    const done = rounds.length > 0;
    return shell(
      <div className="my-auto space-y-5 text-center">
        <p aria-hidden className="text-6xl">{done ? '🎉' : '🤖'}</p>
        <h1 className="text-3xl font-black">{done ? `Well done, ${player.name}!` : `Hello, ${player.name}!`}</h1>
        {done ? (
          <>
            <p aria-label={`${stars} of ${ROUNDS} stars`} className="text-4xl">{'⭐'.repeat(stars)}<span className="opacity-25 grayscale">{'⭐'.repeat(ROUNDS - stars)}</span></p>
            <div role="status" className="space-y-3">
              {saved?.state === 'failed'
                ? <><p className="font-semibold">Your stars are not saved yet.</p><button type="button" onClick={() => void save(first)} className={`${BIG} border-2 border-border bg-card`}>Save again</button></>
                : <p>{saved?.state === 'saved' ? 'Saved. Your teacher can see it.' : 'Saving…'}</p>}
            </div>
            <p className="rounded-2xl bg-muted p-4 text-base">Now tell someone at home what you learned about <strong className="break-words">{lesson.topic}</strong>.</p>
            {player.path.writes && <p className="rounded-2xl bg-muted p-4 text-base"><strong>Level 2:</strong> make one like it by yourself in your exercise book. Show your teacher.</p>}
          </>
        ) : <p className="break-words text-lg text-muted-foreground">{lesson.topic}</p>}
        <button type="button" onClick={start} className={`${BIG} bg-primary !text-2xl text-primary-foreground`}>{done ? 'Do it again' : '▶ Start'}</button>
        <button type="button" onClick={() => { remember(''); setPlayer(null); setRounds([]); setTyped(''); setProblem(''); }} className="min-h-11 px-4 font-semibold text-primary">I am not {player.name}</button>
      </div>,
    );
  }

  const code = round.step !== undefined && /[a-z]/i.test(round.show) || /\n.*[=():]/.test(round.show);
  const lights = /[⬛🟨]/u.test(round.show);
  return shell(
    <>
      <div className="flex items-center gap-2" role="progressbar" aria-label="Questions" aria-valuemin={0} aria-valuemax={ROUNDS} aria-valuenow={at}>
        {rounds.map((_, index) => <span key={index} className={`h-3 flex-1 rounded-full ${index < at ? 'bg-emerald-500' : index === at ? 'bg-primary' : 'bg-muted'}`} />)}
      </div>
      <div className="flex items-start gap-3">
        <h1 aria-live="polite" className="flex-1 text-2xl font-black leading-snug">{round.say}</h1>
        <button type="button" onClick={() => speak(round.say)} aria-label="Hear it again" className="flex h-14 w-14 shrink-0 touch-manipulation items-center justify-center rounded-full bg-muted text-2xl">🔊</button>
      </div>
      {round.show && <div className={`flex min-h-36 items-center justify-center whitespace-pre-wrap break-words rounded-3xl border-2 border-border bg-card p-4 ${code ? 'text-left font-mono text-lg leading-relaxed' : lights ? 'text-center text-3xl leading-none' : 'text-center text-4xl leading-relaxed'}`}>{round.show}</div>}
      <div className={`grid gap-3 ${round.options.every((item) => item.length <= 6 || lights) ? 'grid-cols-3' : ''}`}>
        {round.options.map((option, index) => {
          const good = right && index === round.answer, bad = wrong.includes(index);
          return (
            <button key={`${at}-${option}`} type="button" onClick={() => tap(index)} disabled={bad}
              className={`min-h-20 touch-manipulation whitespace-pre-wrap break-words rounded-3xl border-4 bg-card px-2 py-3 font-bold transition-transform active:scale-95 ${lights ? 'text-xl leading-none' : /\n/.test(option) || /[<("=]/.test(option) ? 'px-4 text-left font-mono text-lg' : option.length <= 4 && !/[a-z]/i.test(option) ? 'text-4xl' : 'text-xl'} ${good ? 'scale-105 border-emerald-500 bg-emerald-500/20' : bad ? 'border-border opacity-30' : 'border-border'}`}>
              {option}
            </button>
          );
        })}
      </div>
      <p role="status" className="min-h-8 text-center text-xl font-bold">{right ? '🌟 Well done!' : wrong.length ? 'Try again. You can do it!' : ''}</p>
    </>,
  );
}
