'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRoomContext } from '@livekit/components-react';
import { RoomEvent, type RemoteParticipant } from 'livekit-client';
import { useAuth } from '@/contexts/auth-context';
import { XMarkIcon } from '@/lib/icons';
import LiveClassPanel, { useClassQuestions } from './LiveClassPanel';

export const CLASS_TOPIC = 'rillcod-class';
const HAND_AGAIN_MS = 10_000;
const HAND_GONE_MS = 25_000;
const REACTIONS = ['👍', '👏', '❓'] as const;
type Signal = { kind: 'changed' } | { kind: 'hand'; up: boolean } | { kind: 'react'; emoji: string } | { kind: 'lower'; identity: string } | { kind: 'recording' };

export function readSignal(payload: Uint8Array): Signal | null {
  try {
    const value = JSON.parse(new TextDecoder().decode(payload));
    if (value?.kind === 'changed') return { kind: 'changed' };
    if (value?.kind === 'recording') return { kind: 'recording' };
    if (value?.kind === 'hand') return { kind: 'hand', up: value.up === true };
    if (value?.kind === 'react' && REACTIONS.includes(value.emoji)) return { kind: 'react', emoji: value.emoji };
    if (value?.kind === 'lower' && typeof value.identity === 'string') return { kind: 'lower', identity: value.identity };
  } catch { /* not ours */ }
  return null;
}

const PILL = 'inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-white';

/**
 * The class around the video: one row of buttons on top and the questions beside it
 * (from below on a phone). Lives inside <LiveKitRoom> and only sends small messages,
 * so joining and reconnecting are untouched.
 */
export default function LiveClassroom({ sessionId, isModerator, host, children }: { sessionId: string; isModerator: boolean; host?: ReactNode; children: ReactNode }) {
  const room = useRoomContext();
  const { profile } = useAuth();
  const questions = useClassQuestions(sessionId);
  const { reload, asked, fromLearners } = questions;
  const [open, setOpen] = useState(false);
  const [myHand, setMyHand] = useState(false);
  const [hands, setHands] = useState<Record<string, { name: string; at: number }>>({});
  const [floating, setFloating] = useState<Array<{ id: number; emoji: string; name: string }>>([]);
  const [recordedAt, setRecordedAt] = useState(0);
  const next = useRef(0);

  const tell = useCallback((signal: Signal) => {
    void room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(signal)), { reliable: true, topic: CLASS_TOPIC }).catch(() => {});
  }, [room]);
  const float = useCallback((emoji: string, name: string) => {
    const id = ++next.current;
    setFloating((all) => [...all.slice(-5), { id, emoji, name }]);
    setTimeout(() => setFloating((all) => all.filter((item) => item.id !== id)), 3000);
  }, []);

  useEffect(() => {
    let soon: ReturnType<typeof setTimeout> | null = null;
    const heard = (payload: Uint8Array, from?: RemoteParticipant, _kind?: unknown, topic?: string) => {
      if (topic !== CLASS_TOPIC || !from) return;
      const signal = readSignal(payload);
      if (!signal) return;
      const name = from.name || 'Learner';
      if (signal.kind === 'changed') {
        // A whole class answering together is one reload, not forty.
        soon ??= setTimeout(() => { soon = null; void reload(); }, 400 + Math.random() * 1200);
      } else if (signal.kind === 'recording') setRecordedAt(Date.now());
      else if (signal.kind === 'react') float(signal.emoji, name);
      else if (signal.kind === 'lower') { if (signal.identity === room.localParticipant.identity) setMyHand(false); }
      else setHands((all) => {
        const rest = { ...all };
        if (signal.up) rest[from.identity] = { name, at: Date.now() }; else delete rest[from.identity];
        return rest;
      });
    };
    room.on(RoomEvent.DataReceived, heard);
    return () => { room.off(RoomEvent.DataReceived, heard); if (soon) clearTimeout(soon); };
  }, [room, reload, float]);

  // A raised hand is repeated, so a teacher who joins or reconnects still sees it.
  useEffect(() => {
    if (!myHand) return;
    tell({ kind: 'hand', up: true });
    const timer = setInterval(() => tell({ kind: 'hand', up: true }), HAND_AGAIN_MS);
    return () => { clearInterval(timer); tell({ kind: 'hand', up: false }); };
  }, [myHand, tell]);
  useEffect(() => {
    const timer = setInterval(() => {
      setHands((all) => {
        const kept = Object.entries(all).filter(([, hand]) => Date.now() - hand.at < HAND_GONE_MS);
        return kept.length === Object.keys(all).length ? all : Object.fromEntries(kept);
      });
      setRecordedAt((at) => (at && Date.now() - at > HAND_GONE_MS ? 0 : at));
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  // A new question from the teacher opens by itself for learners.
  const current = asked?.find((item) => item.open) ?? null;
  const currentId = current?.id ?? null;
  useEffect(() => { if (currentId && !isModerator) setOpen(true); }, [currentId, isModerator]);

  const waiting = isModerator ? fromLearners.filter((item) => !item.answered).length : current && !current.mine.length ? 1 : 0;
  const up = Object.entries(hands).sort(([, a], [, b]) => a.at - b.at);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-white/10 bg-black/70 px-2 py-1.5 [scrollbar-width:none]">
        <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={`${PILL} ${open ? 'bg-primary' : 'bg-white/15'}`}>
          {isModerator ? 'Ask the class' : 'Questions'}
          {waiting > 0 && <span className="rounded-full bg-amber-400 px-1.5 text-[11px] font-bold text-black">{waiting}</span>}
        </button>
        {isModerator ? host : (
          <>
            <button type="button" aria-pressed={myHand} onClick={() => setMyHand((value) => !value)} className={`${PILL} ${myHand ? 'bg-amber-500 text-black' : 'bg-white/15'}`}>✋ {myHand ? 'Lower hand' : 'Raise hand'}</button>
            {REACTIONS.map((emoji) => <button key={emoji} type="button" aria-label={`Send ${emoji}`} onClick={() => { tell({ kind: 'react', emoji }); float(emoji, 'You'); }} className={`${PILL} bg-white/15 text-base`}>{emoji}</button>)}
          </>
        )}
      </div>
      {!isModerator && recordedAt > 0 && (
        <p className="flex shrink-0 items-center gap-2 bg-black/70 px-3 py-1 text-xs text-white">
          <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-rose-500" />The teacher’s screen and voice are being recorded. You are not.
        </p>
      )}
      {isModerator && up.length > 0 && (
        <div className="flex shrink-0 items-center gap-2 overflow-x-auto bg-amber-400 px-3 py-1 text-xs font-semibold text-black">
          <span className="shrink-0">✋ Hands up:</span>
          {up.map(([identity, hand]) => (
            <button key={identity} type="button" title="Lower this hand" className="min-h-9 shrink-0 rounded-full bg-black/10 px-3"
              onClick={() => { tell({ kind: 'lower', identity }); setHands(({ [identity]: _gone, ...rest }) => rest); }}>{hand.name} ×</button>
          ))}
        </div>
      )}
      <div className="relative flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          {children}
          <div aria-live="polite" className="pointer-events-none absolute bottom-24 left-3 z-20 space-y-1">
            {floating.map((item) => <p key={item.id} className="w-fit rounded-full bg-black/70 px-3 py-1 text-sm text-white">{item.emoji} {item.name}</p>)}
          </div>
        </div>
        {open && (
          <aside aria-label="Class questions" className="absolute inset-x-0 bottom-0 z-30 flex max-h-[70%] flex-col rounded-t-2xl border-t border-border bg-background md:static md:max-h-none md:w-96 md:shrink-0 md:rounded-none md:border-l md:border-t-0">
            <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-1">
              <p className="text-sm font-bold text-foreground">Class questions</p>
              <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="flex min-h-11 min-w-11 items-center justify-center text-muted-foreground"><XMarkIcon className="h-5 w-5" /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-8">
              <LiveClassPanel sessionId={sessionId} canManage={isModerator} userId={profile?.id} live questions={questions} onChanged={() => tell({ kind: 'changed' })} />
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
