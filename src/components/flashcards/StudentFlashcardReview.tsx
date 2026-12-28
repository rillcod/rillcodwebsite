'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getTemplateStyle } from '@/components/flashcards/templates';
import FlashcardMarkdown from './FlashcardMarkdown';

type Card = { id: string; front: string; back: string; front_image_url?: string; back_image_url?: string; template?: string };
type Answer = { id: string; confidence: number; seconds: number };
const CHOICES = [
  { value: 1, label: 'Not yet', key: '1', look: 'border-amber-600 bg-amber-500/15' },
  { value: 3, label: 'Nearly', key: '2', look: 'border-sky-600 bg-sky-500/15' },
  { value: 5, label: 'I knew it', key: '3', look: 'border-emerald-600 bg-emerald-500/15' },
] as const;
/** A round a child can finish in one sitting. The rest wait for the next one. */
const ROUND = 12;
const MAIN = 'min-h-14 w-full rounded-2xl bg-primary px-6 text-lg font-bold text-primary-foreground disabled:opacity-60';
const SIDE = 'min-h-14 w-full rounded-2xl border border-border bg-card px-6 text-lg font-bold';

const mixed = <T,>(list: T[]): T[] => { const out = [...list]; for (let i = out.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out; };

/**
 * One round of practice cards: think, say it, turn the card, be honest. A card they did not know comes back
 * before the round ends. The first answer to each card is the one that is saved.
 */
export default function StudentFlashcardReview({ deckId, deckTitle, onComplete, onExit }: { deckId: string; deckTitle: string; onComplete: () => void; onExit: () => void }) {
  const [queue, setQueue] = useState<Card[]>([]);
  const [total, setTotal] = useState(0);
  const [left, setLeft] = useState(0);
  const [turned, setTurned] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'done' | 'problem'>('loading');
  const [result, setResult] = useState<{ studied: number; known: number; earned: boolean } | null>(null);
  const [unsaved, setUnsaved] = useState(0);
  const [saving, setSaving] = useState(false);
  const seen = useRef(new Set<string>());
  const firstTry = useRef(0);
  const waiting = useRef<Answer[]>([]);
  const sending = useRef<Promise<void>>(Promise.resolve());
  const since = useRef(0);

  const load = useCallback(async () => {
    setState('loading'); setResult(null); setUnsaved(0); setTurned(false);
    seen.current = new Set(); firstTry.current = 0; waiting.current = [];
    try {
      const get = async (mode: string): Promise<Card[]> => { const res = await fetch(`/api/flashcards/decks/${deckId}/due?mode=${mode}`, { cache: 'no-store' }); if (!res.ok) throw new Error('cards'); return (await res.json()).data ?? []; };
      const due = await get('due');
      const cards = mixed(due.length ? due : await get('all')).slice(0, ROUND);
      setLeft(Math.max(0, due.length - ROUND)); setQueue(cards); setTotal(cards.length); since.current = Date.now(); setState('ready');
    } catch { setState('problem'); }
  }, [deckId]);
  useEffect(() => { void load(); }, [load]);

  /** Answers leave in order. One that did not arrive stays, and goes with the next one. */
  const push = useCallback(() => {
    sending.current = sending.current.then(async () => {
      while (waiting.current.length) {
        const one = waiting.current[0];
        try {
          const res = await fetch(`/api/flashcards/cards/${one.id}/review`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ correct: one.confidence >= 3, confidence: one.confidence, studyTimeSeconds: one.seconds }) });
          if (!res.ok) break;
          waiting.current = waiting.current.slice(1);
        } catch { break; }
      }
      setUnsaved(waiting.current.length);
    });
    return sending.current;
  }, []);

  const finish = useCallback(async () => {
    setSaving(true);
    await push();
    if (!waiting.current.length) {
      const res = await fetch(`/api/flashcards/decks/${deckId}/sessions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => null);
      const json = res?.ok ? await res.json().catch(() => null) : null;
      setResult(json ? { studied: json.studied, known: json.known, earned: json.earned } : null);
    }
    setSaving(false);
  }, [deckId, push]);

  const answer = useCallback((confidence: number) => {
    const [card, ...rest] = queue;
    if (!card || !turned) return;
    if (!seen.current.has(card.id)) {
      seen.current.add(card.id);
      if (confidence >= 3) firstTry.current += 1;
      waiting.current.push({ id: card.id, confidence, seconds: Math.min(600, Math.round((Date.now() - since.current) / 1000)) });
      void push();
    }
    // Not known yet: it comes back after a few others.
    const next = confidence >= 3 ? rest : [...rest.slice(0, 3), card, ...rest.slice(3)];
    since.current = Date.now(); setTurned(false); setQueue(next);
    if (!next.length) { setState('done'); void finish(); }
  }, [queue, turned, push, finish]);

  useEffect(() => {
    if (state !== 'ready') return;
    const press = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); setTurned((old) => !old); }
      const choice = CHOICES.find((one) => one.key === event.key);
      if (choice) answer(choice.value);
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [state, answer]);

  const card = queue[0];
  const known = total - queue.length;
  const look = getTemplateStyle(card?.template);
  const picture = turned ? card?.back_image_url : card?.front_image_url;
  return (
    <div role="dialog" aria-modal="true" aria-label={deckTitle} className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background text-foreground">
      <header className="mx-auto w-full max-w-xl space-y-3 px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-4"><p className="min-w-0 truncate font-bold">{deckTitle}</p><button type="button" onClick={onExit} className="min-h-11 shrink-0 px-2 font-bold text-primary">Stop</button></div>
        {state === 'ready' && total > 0 && <div role="progressbar" aria-label="Cards you know" aria-valuenow={known} aria-valuemin={0} aria-valuemax={total} className="h-4 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-emerald-600 transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${(known / total) * 100}%` }} /></div>}
      </header>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-5 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5">
        {state === 'loading' && <p role="status" className="text-center text-lg">Getting your cards…</p>}
        {state === 'problem' && <div role="alert" className="space-y-4 text-center"><p className="text-xl font-bold">Your cards did not open</p><p>Check your internet, then try again.</p><button type="button" onClick={() => void load()} className={MAIN}>Try again</button></div>}
        {state === 'ready' && !card && <div className="space-y-4 text-center"><p className="text-xl font-bold">There are no cards here yet</p><button type="button" onClick={onExit} className={MAIN}>Go back</button></div>}
        {state === 'ready' && card && <>
          <div key={`${card.id}-${turned}-${queue.length}`} aria-live="polite" className={`kid-pop flex min-h-72 flex-col items-center justify-center gap-4 rounded-3xl p-6 text-center shadow-lg sm:min-h-80 ${turned || !look.front ? look.back : look.front} ${look.text}`}>
            {picture && <img src={picture} alt="" className="max-h-40 rounded-2xl object-contain" />}
            <FlashcardMarkdown content={turned ? card.back : card.front} className="w-full break-words text-2xl font-bold leading-snug" />
          </div>
          {turned ? (
            <fieldset className="space-y-3"><legend className="w-full text-center text-lg font-semibold">Did you know it?</legend><div className="grid grid-cols-3 gap-2 sm:gap-3">{CHOICES.map((one) => <button key={one.value} type="button" onClick={() => answer(one.value)} className={`min-h-16 rounded-2xl border-2 px-2 text-base font-bold sm:text-lg ${one.look}`}>{one.label}</button>)}</div></fieldset>
          ) : <div className="space-y-3 text-center"><p className="text-lg font-semibold">Think first. Say your answer.</p><button type="button" onClick={() => setTurned(true)} className={MAIN}>Turn the card</button></div>}
        </>}
        {state === 'done' && (
          <div className="team-cheer space-y-4 text-center">
            <Cheer />
            <h2 className="text-3xl font-bold">You know all {total} cards</h2>
            <p className="text-lg">{firstTry.current === total ? 'You knew every one the first time.' : `You knew ${firstTry.current} the first time, and you learnt the rest.`}</p>
            {result?.earned && <p className="text-lg font-bold">You earned points for this round.</p>}
            <p role="status">{saving ? 'Saving…' : unsaved > 0 ? `${unsaved} answer${unsaved === 1 ? ' is' : 's are'} not saved yet.` : ''}</p>
            {unsaved > 0 && !saving ? <button type="button" onClick={() => void finish()} className={MAIN}>Save again</button> : <button type="button" disabled={saving} onClick={onComplete} className={MAIN}>Finish</button>}
            {left > 0 && !saving && unsaved === 0 && <button type="button" onClick={() => void load()} className={SIDE}>Do {Math.min(left, ROUND)} more</button>}
          </div>
        )}
      </main>
    </div>
  );
}

const PIECES = ['#3987E5', '#C98500', '#D95926', '#059669'];
/** A few falling pieces of paper. Nothing moves for anyone who asked for less motion. */
const Cheer = () => <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden motion-reduce:hidden">{Array.from({ length: 28 }, (_, i) => <span key={i} className="kid-paper absolute -top-4 h-3 w-2 rounded-sm" style={{ left: `${(i * 37) % 100}%`, background: PIECES[i % 4], '--i': i % 9 } as React.CSSProperties} />)}</div>;
