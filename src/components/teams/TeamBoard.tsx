'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { TeamTalk } from '@/components/teams/TeamTalk';
import type { BoardView } from '@/lib/teams/ideas';

const MAIN = 'min-h-12 w-full touch-manipulation rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground disabled:opacity-60';
const SMALL = 'min-h-11 touch-manipulation rounded-xl border border-border bg-background px-3 text-sm font-semibold disabled:opacity-60';
const FIELD = 'w-full rounded-xl border border-border bg-background px-3 py-3 text-base text-foreground';

/** The team thinks together, in one room or from home: my idea first, then everyone's, then one choice and a report. */
export function TeamBoard({ token, step, mates }: { token: string; step: string; mates: Array<{ key: string; name: string }> }) {
  const router = useRouter();
  const keep = `team-me|${token}`;
  const [who, setWho] = useState('');
  const [view, setView] = useState<(BoardView & { news: string }) | null>(null);
  const [idea, setIdea] = useState('');
  const [reply, setReply] = useState<{ to: string; words: string } | null>(null);
  const [hard, setHard] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const ask = useCallback(async (me: string, body: Record<string, unknown>) => {
    const res = await fetch(`/api/my-team/${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ step, who: me, ...body }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'That did not work. Please try again.');
    return json.data as BoardView & { news: string };
  }, [token, step]);
  const look = useCallback((me: string) => { ask(me, { board: 'look' }).then(setView).catch(() => undefined); }, [ask]);
  const be = (me: string) => { setWho(me); setView(null); setNote(''); setReply(null); try { if (me) localStorage.setItem(keep, me); else localStorage.removeItem(keep); } catch { /* This phone does not keep it. */ } };

  // eslint-disable-next-line react-hooks/set-state-in-effect -- the phone remembers who used it last
  useEffect(() => { try { const last = localStorage.getItem(keep) ?? ''; if (mates.some((one) => one.key === last)) setWho(last); } catch { /* Nothing kept. */ } }, [keep, mates]);
  // Teammates may be writing from other homes.
  useEffect(() => {
    if (!who) return;
    look(who);
    const again = () => { if (document.visibilityState === 'visible') look(who); };
    const timer = window.setInterval(again, 30_000);
    document.addEventListener('visibilitychange', again);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', again); };
  }, [who, look]);

  const act = async (body: Record<string, unknown>, after?: () => void) => {
    setBusy(true); setNote('');
    try { setView(await ask(who, body)); after?.(); }
    catch (error) { setNote(error instanceof TypeError ? 'No internet. Your words are still here. Try again when it is back.' : (error as Error).message); }
    finally { setBusy(false); }
  };
  const me = mates.find((one) => one.key === who);

  return (
    <section aria-label="Our ideas" className="space-y-4 rounded-2xl border border-border bg-card p-4">
      <div><h3 className="text-lg font-bold">Our ideas</h3><p className="text-sm text-muted-foreground">Think together here, in class or from home. Your teacher can read this.</p></div>
      {!me && <div className="space-y-2"><p className="font-semibold">Who are you?</p><div className="flex flex-wrap gap-2">{mates.map((one) => <button key={one.key} type="button" onClick={() => be(one.key)} className={SMALL}>{one.name}</button>)}</div></div>}
      {me && <p className="flex flex-wrap items-center justify-between gap-x-4 text-sm"><span>You are <b>{me.name}</b></span><button type="button" onClick={() => be('')} className="min-h-11 font-semibold text-primary">Someone else</button></p>}
      {me && <TeamTalk key={who} token={token} who={who} />}
      {me && !view && <p role="status" className="text-sm text-muted-foreground">Opening your ideas…</p>}
      {me && view && (<>
        {view.closed && <p className="font-semibold">Your teacher has closed the ideas for now.</p>}
        {!view.closed && !view.ideas && <p className="text-sm">{view.shared ? `${view.shared} of ${view.of} in your team have shared an idea. Add yours to see them.` : 'Nobody has shared yet. You can be the first.'}</p>}
        {view.ideas && (
          <ul className="space-y-3">
            {view.ideas.map((one) => (
              <li key={one.id} className={`space-y-2 rounded-xl border p-3 ${one.chosen ? 'border-2 border-emerald-600 bg-emerald-500/10' : 'border-border bg-background'}`}>
                {one.chosen && <p className="text-sm font-bold">The idea we chose</p>}
                <p className="break-words font-medium">{one.words}</p>
                <p className="text-sm text-muted-foreground">{one.mine ? 'You' : one.name}{one.likes > 0 && `, liked by ${one.likes}`}</p>
                {one.replies.map((said) => <p key={said.id} className="break-words border-l-2 border-border pl-3 text-sm"><b>{said.name}</b> {said.words}</p>)}
                {!view.closed && (
                  <div className="flex flex-wrap gap-2">
                    {!one.mine && <button type="button" disabled={busy} aria-pressed={one.liked} onClick={() => void act({ board: 'like', idea: one.id })} className={one.liked ? `${SMALL} border-primary text-primary` : SMALL}>{one.liked ? '✓ You like this' : 'I like this'}</button>}
                    <button type="button" disabled={busy} onClick={() => setReply(reply?.to === one.id ? null : { to: one.id, words: '' })} className={SMALL}>Reply</button>
                    {!one.chosen && <button type="button" disabled={busy} onClick={() => void act({ board: 'choose', idea: one.id }, () => router.refresh())} className={SMALL}>Choose this one</button>}
                  </div>
                )}
                {reply?.to === one.id && (
                  <div className="space-y-2">
                    <label className="block space-y-1 text-sm font-semibold"><span>Your reply</span><textarea rows={2} maxLength={280} placeholder="What if we also…" value={reply.words} onChange={(event) => setReply({ to: one.id, words: event.target.value })} className={`${FIELD} font-normal`} /></label>
                    <button type="button" disabled={busy || !reply.words.trim()} onClick={() => void act({ board: 'reply', idea: one.id, words: reply.words }, () => setReply(null))} className={SMALL}>Send reply</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {!view.closed && (
          <div className="space-y-2">
            <label className="block space-y-1 font-semibold"><span>{view.ideas ? 'Another idea' : 'Your idea for this step'}</span><textarea rows={2} maxLength={280} value={idea} onChange={(event) => setIdea(event.target.value)} className={`${FIELD} font-normal`} /></label>
            <button type="button" disabled={busy || !idea.trim()} onClick={() => void act({ board: 'idea', words: idea }, () => setIdea(''))} className={view.ideas ? SMALL : MAIN}>Share my idea</button>
          </div>
        )}
        {view.ideas && (
          <div className="space-y-3 border-t border-border pt-4">
            <h4 className="font-bold">Tell our teacher</h4>
            {view.report && <p role="status" className="rounded-xl border border-emerald-600 bg-emerald-500/10 p-3 text-sm font-medium">{view.report.name} sent the report on {new Date(view.report.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}. Your teacher can read it now.</p>}
            <p className="text-sm text-muted-foreground">Your ideas, your choice and your answers go with the report.</p>
            <label className="block space-y-1 text-sm font-semibold"><span>What is hard for us? (You can leave this empty)</span><textarea rows={2} maxLength={280} value={hard} onChange={(event) => setHard(event.target.value)} className={`${FIELD} font-normal`} /></label>
            <button type="button" disabled={busy} onClick={() => void act({ board: 'report', hard }, () => setHard(''))} className={view.report ? `${SMALL} w-full` : MAIN}>{view.report ? 'Send a new report' : 'Send our report'}</button>
            {view.report && <a href={`https://wa.me/?text=${encodeURIComponent(view.news)}`} target="_blank" rel="noopener noreferrer" className={`${SMALL} flex w-full items-center justify-center text-center`}>Share our news on WhatsApp</a>}
          </div>
        )}
      </>)}
      {note && <p role="alert" className="rounded-xl border-2 border-amber-500 bg-amber-500/10 p-3 font-medium">{note}</p>}
    </section>
  );
}
