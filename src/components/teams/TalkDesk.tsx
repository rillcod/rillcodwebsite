'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { clock, dayAndTime } from '@/components/teams/TeamTalk';
import { mergeLines, sinceFor, TALK_MINUTES, type Line, type Talk } from '@/lib/teams/talk';

const MAIN = 'inline-flex min-h-12 touch-manipulation items-center justify-center rounded-xl bg-primary px-5 text-center text-[15px] font-semibold text-primary-foreground disabled:opacity-50';
const SIDE = 'inline-flex min-h-12 touch-manipulation items-center justify-center rounded-xl border border-border bg-background px-4 text-center text-[15px] font-semibold text-foreground disabled:opacity-50';
const LINK = 'min-h-11 text-sm font-semibold text-primary disabled:opacity-60';
const FIELD = 'min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground';
type Now = { talk: Talk | null; last: string | null; lines: Record<string, Line[]> };

/** The teacher opens a short typed talk for the teams, watches every team at once, and closes it. */
export function TalkDesk({ room, name, teams, links }: { room: string; name: string; teams: Array<{ id: string; name: string; members: unknown[] }>; /** Each team's name and link, for the message to families. */ links: string }) {
  const [now, setNow] = useState<Now | null>(null);
  const [minutes, setMinutes] = useState(20);
  const [at, setAt] = useState('');
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const held = useRef<{ id: string; lines: Record<string, Line[]> }>({ id: '', lines: {} });

  const look = useCallback(async () => {
    const since = sinceFor(Object.values(held.current.lines).flat().sort((a, b) => a.at.localeCompare(b.at)));
    const res = await fetch(`/api/project-groups/live?class=${room}${since ? `&since=${encodeURIComponent(since)}` : ''}`, { cache: 'no-store' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'The live talk could not be loaded.');
    const { talk, last, teams: fresh } = json.data as { talk: Talk | null; last: string | null; teams: Record<string, Line[]> };
    // An open talk that has just ended keeps its words on the page.
    const id = talk?.id ?? held.current.id;
    const old = !talk || id === held.current.id ? held.current.lines : {};
    held.current = { id, lines: Object.fromEntries(Object.entries(fresh).map(([team, lines]) => [team, mergeLines(old[team] ?? [], lines)])) };
    setNow({ talk, last, lines: held.current.lines });
  }, [room]);

  const live = now?.talk?.state === 'open' || now?.talk?.state === 'away';
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') look().catch(() => undefined); };
    again();
    const timer = live ? window.setInterval(again, 5_000) : undefined;
    document.addEventListener('visibilitychange', again);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', again); };
  }, [look, live]);

  const act = async (body: Record<string, unknown>, after?: () => void) => {
    setBusy(true); setNote('');
    try {
      const res = await fetch('/api/project-groups/live', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ class: room, ...body }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'That did not work. Please try again.');
      if (body.do === 'start') held.current = { id: '', lines: {} };
      after?.(); await look();
    } catch (error) { setNote(error instanceof TypeError ? 'No internet. Please try again.' : (error as Error).message); }
    finally { setBusy(false); }
  };
  const plan = () => { const time = new Date(at); if (Number.isNaN(time.getTime())) setNote('Choose the day and time first.'); else void act({ do: 'plan', at: time.toISOString(), minutes }); };

  if (!now) return null;
  const { talk } = now;
  const invite = talk && `https://wa.me/?text=${encodeURIComponent(`${name}: live talk with your team ${talk.state === 'planned' ? `on ${dayAndTime(talk.at)}, for ${talk.minutes} minutes` : `now, until ${clock(talk.ends)}`}.\nTap your team, tap your name and type. No video and no password.\n\n${links}`)}`;
  const spoke = (lines: Line[]) => new Set(lines.filter((one) => one.kind === 'learner').map((one) => one.name)).size;
  const read = (
    <ul className="grid gap-3 lg:grid-cols-2">
      {teams.map((team) => {
        const lines = now.lines[team.id] ?? [];
        return (
          <li key={team.id} className="space-y-2 rounded-xl border border-border bg-background p-3">
            <p className="flex justify-between gap-3 text-sm"><b className="min-w-0 break-words">{team.name}</b><span className="shrink-0 text-muted-foreground">{spoke(lines)} of {team.members.length} typed</span></p>
            <div tabIndex={0} role="log" aria-label={`What ${team.name} is saying`} className="flex max-h-64 flex-col-reverse gap-2 overflow-y-auto overscroll-contain text-[15px]">
              {!lines.length && <p className="text-sm text-muted-foreground">Nobody has typed yet.</p>}
              {[...lines].reverse().map((one) => <div key={one.id} className="flex items-start justify-between gap-3"><p className="min-w-0 break-words"><b>{one.name}:</b> {one.words}</p>{one.kind === 'learner' && <button type="button" disabled={busy} aria-label={`Remove what ${one.name} wrote`} onClick={() => void act({ do: 'remove', message: one.id })} className={`${LINK} shrink-0`}>Remove</button>}</div>)}
            </div>
          </li>
        );
      })}
    </ul>
  );

  return (
    <section aria-label="Live talk with the teams" className={`space-y-3 rounded-2xl border bg-card p-4 sm:p-5 ${live ? 'border-2 border-emerald-600' : 'border-border'}`}>
      {talk && live ? (<>
        <div><h3 className="text-lg font-bold text-emerald-800 dark:text-emerald-300">● Live talk, until {clock(talk.ends)}</h3><p className="text-[15px] text-muted-foreground">Keep this page open. If you leave it for about four minutes, the teams cannot type until you are back.</p></div>
        <div className="flex flex-col gap-2 sm:flex-row"><a href={invite!} target="_blank" rel="noopener noreferrer" className={MAIN}>Call the teams on WhatsApp</a><button type="button" disabled={busy} onClick={() => { if (window.confirm('End the live talk for every team?')) void act({ do: 'end' }); }} className={SIDE}>End the talk</button></div>
        <form onSubmit={(event) => { event.preventDefault(); if (words.trim()) void act({ do: 'say', words }, () => setWords('')); }} className="flex gap-2"><input aria-label="Say something to every team" placeholder="Say something to every team" maxLength={280} value={words} onChange={(event) => setWords(event.target.value)} className={`${FIELD} min-w-0`} /><button type="submit" disabled={busy || !words.trim()} className={`${SIDE} shrink-0`}>Send</button></form>
        {read}
      </>) : talk ? (<>
        <div><h3 className="text-lg font-bold">Live talk on {dayAndTime(talk.at)}</h3><p className="text-[15px] text-muted-foreground">{talk.minutes} minutes. Open this page then and tap Start.</p></div>
        <div className="flex flex-col gap-2 sm:flex-row"><a href={invite!} target="_blank" rel="noopener noreferrer" className={MAIN}>Tell the families on WhatsApp</a><button type="button" disabled={busy} onClick={() => void act({ do: 'start', minutes: talk.minutes })} className={SIDE}>Start now</button><button type="button" disabled={busy} onClick={() => { if (window.confirm('Cancel this live talk?')) void act({ do: 'end' }); }} className={LINK}>Cancel it</button></div>
      </>) : (<>
        <div><h3 className="text-lg font-bold">Talk with the teams live</h3><p className="text-[15px] text-muted-foreground">Every team types together for a short time while you watch, in class or at home. No video. If a team goes quiet, it gets a question to think about.</p></div>
        <fieldset><legend className="mb-2 text-sm font-semibold">How many minutes?</legend><div className="flex flex-wrap gap-2">{TALK_MINUTES.map((one) => <button key={one} type="button" aria-pressed={minutes === one} onClick={() => setMinutes(one)} className={`h-12 w-14 rounded-xl border text-[15px] font-semibold ${minutes === one ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background'}`}>{one}</button>)}</div></fieldset>
        <button type="button" disabled={busy} onClick={() => void act({ do: 'start', minutes })} className={`${MAIN} w-full sm:w-auto`}>{busy ? 'Working…' : 'Start now'}</button>
        <details><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary">Plan it for later</summary><div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-end"><label className="space-y-1 text-sm font-semibold"><span>Day and time</span><input type="datetime-local" value={at} onChange={(event) => setAt(event.target.value)} className={`${FIELD} font-normal`} /></label><button type="button" disabled={busy} onClick={plan} className={SIDE}>Save the time</button></div></details>
        {now.last && Object.values(now.lines).some((lines) => lines.length > 0) && <details><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary">Read the last talk, {dayAndTime(now.last)}</summary><div className="pt-1">{read}</div></details>}
      </>)}
      {note && <p role="alert" className="text-[15px] font-semibold">{note}</p>}
    </section>
  );
}
