'use client';

import Link from 'next/link';

export type ExamView = 'learners' | 'questions' | 'sheet';
type Tab = { view: ExamView; label: string; href?: string; count?: number; warn?: number };

/** The same row on the exam and on the class mark sheet, so an exam is one place however it was written. */
export function ExamTabs({ at, tabs, onPick, onLeave }: { at: ExamView; tabs: Tab[]; onPick?: (view: ExamView) => void; onLeave?: (event: React.MouseEvent<HTMLAnchorElement>) => void }) {
  const look = (on: boolean) => `inline-flex min-h-11 flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 rounded-xl border px-3 py-1.5 text-center text-sm font-bold ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:border-primary/40'}`;
  return (
    <nav aria-label="Parts of this exam" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      {tabs.map((tab) => {
        const on = tab.view === at;
        const inside = <><span>{tab.label}{tab.count === undefined ? '' : ` (${tab.count})`}</span>{!!tab.warn && <span className="shrink-0 whitespace-nowrap rounded-full bg-amber-400 px-2 py-0.5 text-xs text-amber-950">{tab.warn} to check</span>}</>;
        return tab.href
          ? <Link key={tab.view} href={tab.href} onClick={onLeave} aria-current={on ? 'page' : undefined} className={look(on)}>{inside}</Link>
          : <button key={tab.view} type="button" onClick={() => onPick?.(tab.view)} aria-pressed={on} className={look(on)}>{inside}</button>;
      })}
    </nav>
  );
}
