'use client';

import { useCallback, useEffect, useState } from 'react';
import { ask, problemOf } from '@/components/showcase/AddToShowcase';
import type { Made } from '@/lib/portfolio/made';

type Share = { url: string; until: string } | null;
const LINK = 'inline-flex min-h-11 items-center text-sm font-semibold text-primary disabled:opacity-50';
const day = (value: string) => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' });

/** What a child made, for their parent. It stays private until the parent makes a link, and they can close it. */
export function ChildWork({ child, name }: { child: string; name: string }) {
  const [made, setMade] = useState<Made[] | null>(null);
  const [share, setShare] = useState<Share>(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const load = useCallback(() => {
    setNote('');
    return ask(`/api/portfolio/share?child=${child}`).then((data) => { setMade(data.made); setShare(data.share); }).catch((error) => setNote(problemOf(error)));
  }, [child]);
  useEffect(() => { void load(); }, [load]);

  const act = async (work: () => Promise<void>) => { setBusy(true); setNote(''); try { await work(); } catch (error) { setNote(problemOf(error)); } finally { setBusy(false); } };
  const open = () => act(async () => {
    if (!window.confirm(`Make a link to ${name}’s work? Anyone you give it to can see ${name}’s first name and the work. They cannot see the surname, school, class or results. You can close it any time.`)) return;
    setShare((await ask('/api/portfolio/share', 'POST', { child, agreed: true })).share);
  });
  const close = () => act(async () => { await ask(`/api/portfolio/share?child=${child}`, 'DELETE'); setShare(null); setNote('The link is closed. Nobody can open it now.'); });
  const send = () => act(async () => {
    const text = `See what ${name} made with Rillcod: ${share!.url}`;
    if (navigator.share) { await navigator.share({ text }).catch((error) => { if (error?.name !== 'AbortError') throw error; }); return; }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  });

  const shown = all ? made : made?.slice(0, 4);
  return (
    <section aria-label={`What ${name} has made`} className="rounded-3xl border border-border bg-card p-5 shadow-xl sm:p-6">
      <h2 className="break-words text-lg font-bold text-foreground">What {name} has made</h2>
      {!made && !note && <p role="status" className="mt-1 text-[15px] text-muted-foreground">Opening…</p>}
      {made && !made.length && <p className="mt-1 text-[15px] text-foreground">Nothing yet. Work {name} saves in the Playground will be here.</p>}
      {!!shown?.length && (
        <ul className="mt-2 divide-y divide-border">
          {shown.map((one) => (
            <li key={one.id} className="flex items-center justify-between gap-3 py-2.5">
              <span className="min-w-0"><span className="block break-words text-[15px] font-semibold text-foreground">{one.title}</span><span className="block text-sm text-muted-foreground">{one.kind}, {day(one.day)}</span></span>
              {one.link && <a href={one.link} target="_blank" rel="noopener noreferrer" className={`${LINK} shrink-0`}>Open</a>}
            </li>
          ))}
        </ul>
      )}
      {made && made.length > 4 && !all && <button type="button" onClick={() => setAll(true)} className={LINK}>See all {made.length}</button>}
      {!!made?.length && (
        <div className="mt-2 border-t border-border pt-3">
          <p className="text-[15px] text-foreground">{share ? `Your link opens until ${day(share.until)}. Anyone who has it can see this work.` : 'Only you, the school and Rillcod can see this list.'}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2">
            {share ? <>
              <button type="button" disabled={busy} onClick={() => void send()} className="min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50">Send the link</button>
              <a href={share.url} target="_blank" rel="noopener noreferrer" className={LINK}>See what they see</a>
              <button type="button" disabled={busy} onClick={() => void close()} className={LINK}>Close the link</button>
            </> : <button type="button" disabled={busy} onClick={() => void open()} className="min-h-11 rounded-xl border border-primary/40 bg-primary/5 px-5 text-sm font-semibold text-primary disabled:opacity-50">Share with family</button>}
          </div>
        </div>
      )}
      {note && <p role="status" className="mt-2 text-[15px] font-medium text-foreground">{note}{!made && <button type="button" onClick={() => void load()} className={`${LINK} ml-3`}>Try again</button>}</p>}
    </section>
  );
}
