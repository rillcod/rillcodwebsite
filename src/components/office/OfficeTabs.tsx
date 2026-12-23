'use client';

import { useEffect, useRef } from 'react';

export type OfficeTab = { key: string; label: string; badge?: number };

/** One row of choices that slides sideways on a phone, always showing the chosen one. */
export function OfficeTabs({ label, tabs, current, onSelect, quiet = false, className = '' }: {
  label: string;
  tabs: OfficeTab[];
  current: string;
  onSelect: (key: string) => void;
  /** Lighter look, for choices inside a screen. */
  quiet?: boolean;
  className?: string;
}) {
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const strip = row.current;
    const active = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (strip && active) strip.scrollTo({ left: active.offsetLeft - strip.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2 });
  }, [current]);

  return (
    <nav ref={row} aria-label={label} className={`flex gap-1.5 overflow-x-auto scrollbar-hide touch-pan-x ${className}`}>
      {tabs.map((tab) => {
        const active = tab.key === current;
        return (
          <button key={tab.key} type="button" aria-current={active ? 'page' : undefined} onClick={() => onSelect(tab.key)}
            className={`inline-flex min-h-11 shrink-0 touch-manipulation items-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition-colors ${
              active
                ? quiet ? 'bg-muted text-foreground' : 'bg-primary text-primary-foreground'
                : quiet ? 'text-muted-foreground hover:text-foreground' : 'border border-border bg-card text-foreground hover:bg-muted'
            }`}>
            {tab.label}
            {tab.badge ? (
              <span className={`rounded-full px-1.5 text-xs font-bold tabular-nums ${active && !quiet ? 'bg-white/20' : 'bg-amber-500/20 text-amber-900 dark:text-amber-200'}`}>{tab.badge}</span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
