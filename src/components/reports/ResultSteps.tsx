'use client';

import { ArrowLeftIcon, ArrowRightIcon } from '@/lib/icons';

export type ResultStop = { studentId: string; reportId: string | null; name: string };

/** "Ada O.", so two learners with the same first name are told apart. */
const brief = (name: string) => { const [one, two] = name.trim().split(/\s+/); return two ? `${one} ${two[0]}.` : one || 'Learner'; };
const STEP = 'flex min-h-11 min-w-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-40';

/** Back and next with the names, and a list to go straight to any learner. */
export function ResultSteps({ stops, at, busy, onGo }: { stops: readonly ResultStop[]; at: number; busy: boolean; onGo: (index: number) => void }) {
  if (stops.length < 2 || at < 0) return null;
  const before = stops[at - 1], after = stops[at + 1];
  return (
    <nav aria-label="Other results" className="grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 sm:max-w-md">
      <button type="button" aria-label={before ? `Back to ${before.name}` : 'This is the first'} disabled={!before || busy} onClick={() => onGo(at - 1)} className={STEP}>
        <ArrowLeftIcon className="h-4 w-4 shrink-0" /><span className="truncate">{before ? brief(before.name) : 'Back'}</span>
      </button>
      <label className="relative flex min-h-11 items-center rounded-lg border border-border bg-card px-3 text-sm font-semibold tabular-nums focus-within:ring-2 focus-within:ring-primary">
        <span aria-hidden>{at + 1} of {stops.length} ▾</span>
        <select aria-label="Go to another learner" disabled={busy} value={at} onChange={(event) => onGo(Number(event.target.value))} className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0">
          {stops.map((stop, index) => <option key={`${stop.studentId}${stop.reportId ?? ''}`} value={index}>{index + 1}. {stop.name}</option>)}
        </select>
      </label>
      <button type="button" aria-label={after ? `Next, ${after.name}` : 'This is the last'} disabled={!after || busy} onClick={() => onGo(at + 1)} className={`${STEP} justify-end`}>
        <span className="truncate">{after ? brief(after.name) : 'Next'}</span><ArrowRightIcon className="h-4 w-4 shrink-0" />
      </button>
    </nav>
  );
}
