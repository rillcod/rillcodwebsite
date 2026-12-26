'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowPathIcon, PauseIcon, PlayIcon, XMarkIcon } from '@/lib/icons';
import type { SpeechPart } from '@/lib/ai/lesson-speech';

const VOICES = [{ id: 'athena', name: 'Her voice' }, { id: 'draco', name: 'His voice' }];
const SPEEDS = [0.85, 1, 1.15];
const KEEP = 'lesson-voice';
const FLAT = 'min-h-11 rounded-lg px-3 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-40';

/**
 * Reads the lesson aloud, one part at a time, in a natural voice. The words are on the screen
 * as they are read. The next part is made ready while this one plays, so there are no gaps.
 */
export default function NeuralVoiceReader({ parts, title, isOpen, onClose }: { parts: SpeechPart[]; title?: string; isOpen: boolean; onClose: () => void }) {
  const [at, setAt] = useState(0);
  const [state, setState] = useState<'stopped' | 'loading' | 'playing' | 'failed'>('stopped');
  const [voice, setVoice] = useState(VOICES[0].id);
  const [speed, setSpeed] = useState(1);
  const audio = useRef<HTMLAudioElement | null>(null);
  const ready = useRef(new Map<string, Promise<string>>());
  const turn = useRef(0);
  const part = parts[Math.min(at, parts.length - 1)];

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEEP) ?? '{}');
      if (VOICES.some((item) => item.id === saved.voice)) setVoice(saved.voice);
      if (SPEEDS.includes(saved.speed)) setSpeed(saved.speed);
    } catch { /* The first voice is used. */ }
  }, []);
  const keep = (next: { voice?: string; speed?: number }) => { try { localStorage.setItem(KEEP, JSON.stringify({ voice, speed, ...next })); } catch { /* Not needed to listen. */ } };

  const sound = useCallback((index: number, who: string): Promise<string> => {
    const key = `${who}:${index}:${parts[index]?.words}`;
    const had = ready.current.get(key);
    if (had) return had;
    const asked = (async () => {
      const reply = await fetch('/api/ai/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: parts[index].words, voice: who }) });
      if (!reply.ok) throw new Error(String(reply.status));
      if (!(reply.headers.get('content-type') ?? '').includes('application/json')) return URL.createObjectURL(await reply.blob());
      const { url } = await reply.json();
      if (!url) throw new Error('no sound');
      return url as string;
    })();
    ready.current.set(key, asked);
    asked.catch(() => ready.current.delete(key));
    return asked;
  }, [parts]);

  const pause = useCallback(() => { turn.current += 1; audio.current?.pause(); setState('stopped'); }, []);

  const play = useCallback(async (index: number, who = voice, rate = speed) => {
    const mine = (turn.current += 1);
    audio.current?.pause();
    setAt(index); setState('loading');
    try {
      const url = await sound(index, who);
      if (turn.current !== mine) return;
      const player = (audio.current ??= new Audio());
      if (player.src !== url) player.src = url;
      player.playbackRate = rate;
      player.onended = () => { if (index + 1 < parts.length) void play(index + 1, who, player.playbackRate); else setState('stopped'); };
      player.onerror = () => setState('failed');
      await player.play();
      if (turn.current !== mine) { player.pause(); return; }
      setState('playing');
      if (index + 1 < parts.length) sound(index + 1, who).catch(() => undefined);
    } catch { if (turn.current === mine) setState('failed'); }
  }, [parts, sound, speed, voice]);

  useEffect(() => { if (!isOpen) pause(); }, [isOpen, pause]);
  useEffect(() => () => { turn.current += 1; audio.current?.pause(); }, []);

  if (!isOpen || !part) return null;
  const going = state === 'playing' || state === 'loading';
  return (
    <section aria-label={`Listen to ${title || 'this lesson'}`} className="fixed inset-x-0 bottom-[calc(var(--app-bottom-nav-height)+var(--app-sticky-actions-height))] z-50 border-t border-border bg-card p-4 text-foreground shadow-2xl sm:inset-x-auto sm:bottom-6 sm:left-6 sm:w-[26rem] sm:rounded-2xl sm:border">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">{part.title || title || 'Lesson'}</p>
        <span className="text-sm tabular-nums text-muted-foreground">{at + 1} of {parts.length}</span>
        <button type="button" onClick={onClose} aria-label="Close" className="grid h-11 w-11 place-items-center rounded-lg hover:bg-muted"><XMarkIcon className="h-5 w-5" /></button>
      </div>
      <p aria-hidden className="mt-1 max-h-24 overflow-y-auto text-[15px] leading-relaxed text-muted-foreground">{part.words}</p>
      {state === 'failed' && <p role="alert" className="mt-2 text-sm text-rose-600 dark:text-rose-400">The voice could not be loaded. Check the internet and press Play.</p>}
      <div className="mt-3 flex items-center justify-between gap-1">
        <button type="button" className={FLAT} disabled={at === 0} onClick={() => (going ? void play(at - 1) : setAt(at - 1))}>Back</button>
        <button type="button" onClick={() => {
          if (state === 'playing') { audio.current?.pause(); turn.current += 1; setState('stopped'); } else if (state !== 'loading') void play(at);
        }} className="flex min-h-12 min-w-32 items-center justify-center gap-2 rounded-full bg-primary px-6 text-base font-semibold text-primary-foreground">
          {state === 'loading' ? <ArrowPathIcon className="h-5 w-5 animate-spin" /> : state === 'playing' ? <PauseIcon className="h-5 w-5" /> : <PlayIcon className="h-5 w-5" />}
          {state === 'loading' ? 'Loading' : state === 'playing' ? 'Pause' : 'Play'}
        </button>
        <button type="button" className={FLAT} disabled={at >= parts.length - 1} onClick={() => (going ? void play(at + 1) : setAt(at + 1))}>Next</button>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3">
        <div role="group" aria-label="Voice" className="flex">{VOICES.map((item) => <button key={item.id} type="button" aria-pressed={voice === item.id} onClick={() => { setVoice(item.id); keep({ voice: item.id }); if (going) void play(at, item.id); }} className={`${FLAT} ${voice === item.id ? 'underline decoration-2 underline-offset-4' : '!text-muted-foreground'}`}>{item.name}</button>)}</div>
        <button type="button" className={FLAT} onClick={() => { const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; setSpeed(next); keep({ speed: next }); if (audio.current) audio.current.playbackRate = next; }}>{speed === 1 ? 'Normal speed' : speed < 1 ? 'Slower' : 'Faster'}</button>
      </div>
    </section>
  );
}
