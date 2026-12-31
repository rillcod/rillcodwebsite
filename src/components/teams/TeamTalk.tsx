'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { mergeLines, sinceFor, type Line, type Talk } from '@/lib/teams/talk';

export const clock = (at: string) => new Date(at).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(' ', '');
export const dayAndTime = (at: string) => `${new Date(at).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}, ${clock(at)}`;

/** The live talk of the team, in typed words. It shows only when a teacher has planned or opened one. */
export function TeamTalk({ token, who }: { token: string; who: string }) {
  const [talk, setTalk] = useState<Talk | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const held = useRef<{ id: string; lines: Line[] }>({ id: '', lines: [] });
  const end = useRef<HTMLDivElement>(null);

  const ask = useCallback(async (body: Record<string, unknown>) => {
    const res = await fetch(`/api/my-team/${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ who, since: sinceFor(held.current.lines), ...body }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'That was not sent. Please try again.');
    const now = json.data as { talk: Talk | null; lines: Line[] };
    const before = now.talk && held.current.id === now.talk.id ? held.current.lines : [];
    held.current = { id: now.talk?.id ?? '', lines: mergeLines(before, now.lines) };
    setTalk(now.talk); setLines(held.current.lines);
  }, [token, who]);

  const open = talk?.state === 'open' || talk?.state === 'away';
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') ask({ talk: 'look' }).catch(() => undefined); };
    look();
    const timer = window.setInterval(look, open ? 5_000 : 30_000);
    document.addEventListener('visibilitychange', look);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', look); };
  }, [ask, open]);
  // The newest words stay in view, inside their own box. The page itself does not move.
  useEffect(() => { const box = end.current?.parentElement; if (box) box.scrollTop = box.scrollHeight; }, [lines.length]);

  const say = async () => {
    if (!words.trim() || busy) return;
    setBusy(true); setNote('');
    try { await ask({ talk: 'say', words }); setWords(''); }
    catch (error) { setNote(error instanceof TypeError ? 'No internet. Your words are still here. Send again when it is back.' : (error as Error).message); }
    finally { setBusy(false); }
  };

  if (!talk) return null;
  if (talk.state === 'planned') return <p className="rounded-xl border border-primary bg-primary/10 p-3 text-sm"><b>Live talk with your teacher:</b> {dayAndTime(talk.at)}, for {talk.minutes} minutes. Open this page then and type with your team. No video.</p>;
  return (
    <section aria-label="Live talk" className="space-y-3 rounded-xl border-2 border-emerald-600 bg-background p-3">
      <p className="flex flex-wrap justify-between gap-x-3 text-sm"><b className="text-emerald-800 dark:text-emerald-300">● Live talk with your teacher</b><span className="text-muted-foreground">Until {clock(talk.ends)}</span></p>
      <div role="log" aria-live="polite" tabIndex={0} aria-label="What your team is saying" className="max-h-80 min-h-24 space-y-2 overflow-y-auto overscroll-contain">
        {!lines.length && <p className="text-sm text-muted-foreground">Say hello, then tell your team what you think about this step.</p>}
        {lines.map((one) => (
          <div key={one.id} className={`max-w-[85%] break-words rounded-xl px-3 py-2 ${one.mine ? 'ml-auto bg-primary text-primary-foreground' : one.kind === 'helper' ? 'border border-amber-500 bg-amber-500/10' : one.kind === 'teacher' ? 'border border-emerald-600 bg-emerald-500/10' : 'bg-muted'}`}>
            {!one.mine && <p className="text-xs font-bold">{one.name}</p>}
            <p>{one.words}</p>
          </div>
        ))}
        <div ref={end} />
      </div>
      {talk.state === 'away' ? <p className="text-sm font-semibold">Your teacher has stepped away. You can type again when they are back.</p> : (
        <form onSubmit={(event) => { event.preventDefault(); void say(); }} className="flex gap-2">
          <input aria-label="Type to your team" placeholder="Type to your team" maxLength={280} value={words} onChange={(event) => setWords(event.target.value)} enterKeyHint="send" autoComplete="off" className="min-h-12 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-base text-foreground" />
          <button type="submit" disabled={busy || !words.trim()} className="min-h-12 shrink-0 rounded-xl bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-60">Send</button>
        </form>
      )}
      {note && <p role="alert" className="text-sm font-semibold">{note}</p>}
    </section>
  );
}
