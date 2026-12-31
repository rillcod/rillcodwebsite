'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useBackCloses } from '@/hooks/useBackCloses';
import { getTemplateStyle } from './templates';
import FlashcardMarkdown from './FlashcardMarkdown';

type Card = { id: string; front: string; back: string; template?: string; front_image_url?: string | null; back_image_url?: string | null };

/** Cards big on the screen, for the whole class. Tap to turn, swipe or use the arrows to move. */
export function ShowCards({ title, cards, onClose }: { title: string; cards: Card[]; onClose: () => void }) {
  const [at, setAt] = useState(0);
  const [turned, setTurned] = useState(false);
  const from = useRef(0);
  const swiped = useRef(false);
  useBackCloses(true, onClose);
  const go = useCallback((by: number) => {
    setAt((now) => Math.max(0, Math.min(cards.length - 1, now + by)));
    setTurned(false);
  }, [cards.length]);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown') go(1);
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(-1);
      else if (e.key === 'Escape') onClose();
      else if (e.code === 'Space') setTurned((t) => !t);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [go, onClose]);

  const card = cards[at];
  if (!card) return null;
  const look = getTemplateStyle(card.template);
  const picture = turned ? card.back_image_url : card.front_image_url;
  const step = 'inline-flex min-h-14 items-center gap-2 rounded-2xl border border-border bg-card px-5 text-base font-bold disabled:opacity-40';
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[60] flex flex-col bg-background text-foreground">
      <header className="flex items-center justify-between gap-3 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-8">
        <p className="min-w-0 truncate text-base font-bold">{title}</p>
        <button type="button" onClick={onClose} aria-label="Close" className="grid h-12 w-12 shrink-0 place-items-center rounded-xl hover:bg-muted"><X className="h-6 w-6" /></button>
      </header>
      <main className="flex min-h-0 flex-1 p-4 sm:p-8">
        <button type="button" aria-label={turned ? 'See the question' : 'See the answer'}
          onTouchStart={(e) => { from.current = e.touches[0].clientX; swiped.current = false; }}
          onTouchEnd={(e) => { const moved = e.changedTouches[0].clientX - from.current; if (Math.abs(moved) > 60) { swiped.current = true; go(moved < 0 ? 1 : -1); } }}
          onClick={() => { if (swiped.current) { swiped.current = false; return; } setTurned((t) => !t); }}
          className={`mx-auto flex h-full w-full max-w-5xl flex-col items-center justify-center gap-6 overflow-y-auto rounded-3xl p-6 text-center shadow-lg sm:p-12 ${turned ? look.back : look.front} ${look.text}`}>
          {picture && <img src={picture} alt="" className="max-h-[40dvh] rounded-2xl object-contain" />}
          <FlashcardMarkdown content={turned ? card.back : card.front} className="w-full break-words text-3xl font-bold leading-snug sm:text-5xl sm:leading-snug" />
        </button>
      </main>
      <footer className="flex items-center justify-between gap-3 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-8">
        <button type="button" onClick={() => go(-1)} disabled={at === 0} aria-label="Card before" className={step}><ChevronLeft className="h-5 w-5" /><span className="hidden sm:inline">Before</span></button>
        <div className="text-center">
          <button type="button" onClick={() => setTurned((t) => !t)} className="min-h-14 rounded-2xl bg-primary px-6 text-base font-bold text-primary-foreground sm:px-10">{turned ? 'See the question' : 'See the answer'}</button>
          <p className="mt-1 text-sm text-muted-foreground" aria-live="polite">Card {at + 1} of {cards.length}</p>
        </div>
        <button type="button" onClick={() => go(1)} disabled={at === cards.length - 1} aria-label="Next card" className={step}><span className="hidden sm:inline">Next</span><ChevronRight className="h-5 w-5" /></button>
      </footer>
    </div>
  );
}
