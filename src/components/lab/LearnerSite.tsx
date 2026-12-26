'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

const BUTTON = 'inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg px-4 text-sm font-semibold';

/** A learner's page as the public sees it: their work fills the screen, under one slim bar. */
export function LearnerSite({ title, school, schoolId, film, html }: { title: string; school: string; schoolId: string | null; film: string | null; html: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const player = useRef<HTMLDialogElement>(null);
  const [playing, setPlaying] = useState<string | null>(null);

  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const id = event.data?.film;
      if (typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id)) setPlaying(id);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);
  const [note, setNote] = useState('');
  const share = async () => {
    const link = window.location.href.split(/[?#]/)[0];
    const text = `${title}: we made this website${school && ` at ${school}`} with Rillcod. Have a look!`;
    if (typeof navigator.share === 'function') {
      try { await navigator.share({ title, text, url: link }); return; } catch (error) { if ((error as Error).name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(`${text}\n${link}`); setNote('Copied'); } catch { setNote('Copy the address above'); }
  };
  useEffect(() => { if (playing && !player.current?.open) player.current?.showModal(); }, [playing]);

  return (
    <main className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-2">
        <div className="min-w-0">
          <h1 className="truncate text-sm font-bold">{title}</h1>
          <p className="truncate text-xs text-muted-foreground">Made by learners{school && <> at {schoolId ? <a href={`/showcase/${schoolId}`} className="font-semibold text-primary">{school}</a> : school}</>} with <Link href="/" className="font-semibold text-primary">Rillcod</Link></p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" onClick={() => void share()} className={`${BUTTON} border border-border`}><span aria-live="polite">{note || 'Share'}</span></button>
          {film && <button type="button" onClick={() => setPlaying(film)} className={`${BUTTON} bg-primary text-primary-foreground`}>Watch<span className="hidden sm:inline">&nbsp;the film</span></button>}
        </div>
      </header>
      {/* The learner's own code runs locked away from the rest of the site. */}
      <iframe ref={frame} title={title} srcDoc={html} sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" className="min-h-0 w-full flex-1 border-0 bg-white" />
      <dialog ref={player} aria-label="Film" onClose={() => setPlaying(null)} className="m-auto w-[min(64rem,96vw)] rounded-xl bg-black p-0 backdrop:bg-black/80">
        {playing && <iframe title="Film" src={`https://www.youtube-nocookie.com/embed/${playing}?autoplay=1&rel=0`} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" className="aspect-video w-full border-0" />}
        <div className="flex justify-end p-2"><button type="button" onClick={() => player.current?.close()} className={`${BUTTON} text-white`}>Close</button></div>
      </dialog>
    </main>
  );
}
