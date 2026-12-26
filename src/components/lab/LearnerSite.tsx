'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { FilmPlayer } from '@/components/showcase/Films';

const BUTTON = 'inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg px-4 text-sm font-semibold';

/** A learner's page as the public sees it: their work fills the screen, under one slim bar. */
export function LearnerSite({ title, school, schoolId, film, html }: { title: string; school: string; schoolId: string | null; film: string | null; html: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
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
      <FilmPlayer film={playing} onClose={() => setPlaying(null)} />
    </main>
  );
}
