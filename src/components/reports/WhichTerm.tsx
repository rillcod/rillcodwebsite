'use client';

import { useEffect, useRef } from 'react';
import type { AcademicSession, TermAsk } from '@/lib/reports/academic-period';

const words = (s: AcademicSession) => `${s.termLabel} ${s.periodLabel}`;

/**
 * Asked once for a class in the first three weeks of a term, before anything is typed.
 * That is when results of the finished term are easily saved under the new one.
 */
export function WhichTerm({ ask, name, onBefore, onLive, onBack }: { ask: TermAsk; name: string; onBefore: () => void; onLive: () => void; onBack: () => void }) {
  const began = ask.days === 0 ? 'today' : ask.days === 1 ? 'yesterday' : `${ask.days} days ago`;
  // Focus goes to the question itself, so neither term looks already chosen.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 p-3 sm:items-center" onKeyDown={(e) => { if (e.key === 'Escape') onBack(); }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="which-term" className="w-full max-w-md rounded-2xl border border-border bg-card p-5 outline-none text-foreground shadow-xl">
        <h2 id="which-term" className="text-lg font-bold">Which term are these results for?</h2>
        <p className="mt-1 text-sm text-muted-foreground">{name ? `${name}. ` : ''}{ask.live.termLabel} began {began}. Marks for work done before then belong to {words(ask.before)}.</p>
        <div className="mt-4 grid gap-2">
          <button type="button" onClick={onBefore} className="min-h-14 rounded-xl border border-border bg-background px-4 text-left font-bold hover:border-primary focus-visible:ring-2 focus-visible:ring-primary">{words(ask.before)}<span className="block text-sm font-normal text-muted-foreground">The term that has just ended</span></button>
          <button type="button" onClick={onLive} className="min-h-14 rounded-xl border border-border bg-background px-4 text-left font-bold hover:border-primary focus-visible:ring-2 focus-visible:ring-primary">{words(ask.live)}<span className="block text-sm font-normal text-muted-foreground">The term we are in now</span></button>
        </div>
        <button type="button" onClick={onBack} className="mt-2 min-h-11 text-sm font-semibold text-primary">Go back</button>
      </div>
    </div>
  );
}
