'use client';

import { useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { DAYS, MAX_TERM_WEEKS, MOST_WEEKS, nextDay, termWeekOn, TIMED_MESSAGES, type TermDates, type TimedMessage, type Timing } from '@/lib/communication/message-timing';
import { watToday } from '@/lib/notifications/term-window';

const sayDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const DAY_MS = 86_400_000;

/** One kind of message: when it goes, in words, and the weeks and day to choose from. */
export function MessageTiming({ message, timing, terms, on, saving, onSave }: {
  message: TimedMessage; timing: Timing; terms: TermDates[]; /** Its own switch is on */ on: boolean; saving: boolean; onSave: (next: Timing) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<Timing | null>(null);
  const kind = TIMED_MESSAGES[message];
  const today = watToday();
  // These two are not counted from our own term dates, so no dates are shown.
  const ownWeeks = message === 'week_done' || message === 'school_fees';
  const most = MOST_WEEKS[message];
  const now = termWeekOn(terms, today);
  // In the holidays the dates shown are those of the term that comes next.
  const term = now?.term ?? terms.filter((t) => t.start_date && t.start_date > today).sort((a, b) => a.start_date!.localeCompare(b.start_date!))[0] ?? null;
  const start = term?.start_date ? new Date(`${term.start_date.slice(0, 10)}T12:00:00Z`).getTime() : null;
  const length = start && term?.end_date ? Math.ceil((new Date(`${term.end_date.slice(0, 10)}T12:00:00Z`).getTime() - start + DAY_MS) / (7 * DAY_MS)) : 13;
  const shown = draft ?? timing;
  const count = Math.min(MAX_TERM_WEEKS, Math.max(length, ...shown.weeks));
  const next = on && !ownWeeks && (timing.weeks.length > 0 || timing.day !== null) ? nextDay(message, timing, terms, today) : null;

  const weeksSaid = timing.weeks.length ? `Only ${timing.weeks.length === 1 ? 'week' : 'weeks'} ${timing.weeks.join(', ')} of the term` : kind.when;
  const daySaid = timing.day === null ? '' : `, ${kind.day === 'from' ? 'from' : 'on'} ${DAYS[timing.day]}`;
  const toggle = (week: number) => setDraft({ ...shown, weeks: shown.weeks.includes(week) ? shown.weeks.filter((w) => w !== week) : [...shown.weeks, week].sort((a, b) => a - b) });

  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="text-sm text-foreground">{weeksSaid}{daySaid}.{next ? ` Next: ${sayDay(next)}.` : ''}</p>
        {!draft && <button type="button" onClick={() => setDraft(timing)} aria-label={`Choose when: ${kind.label}`} className="min-h-11 text-sm font-semibold text-primary underline underline-offset-4">Choose when</button>}
      </div>
      {draft && (
        <div className="mt-2 rounded-xl border border-border p-3">
          <p className="text-sm font-semibold text-foreground">{message === 'week_done' ? 'After which weeks of lessons?' : message === 'school_fees' ? 'Which weeks of that school’s term?' : `Which weeks${term?.term_label ? `? Dates are for ${term.term_label}` : ' of the term?'}`}</p>
          <p className="text-sm text-muted-foreground">{draft.weeks.length ? 'The same weeks every term. Nothing goes in other weeks.' : message === 'school_fees' ? `None picked: ${kind.when}.` : 'None picked, so it is not limited to any week.'}</p>
          <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-7">
            {Array.from({ length: count }, (_, i) => i + 1).map((week) => {
              const picked = draft.weeks.includes(week);
              return (
                <button key={week} type="button" aria-pressed={picked} disabled={!picked && Boolean(most) && draft.weeks.length >= most!} onClick={() => toggle(week)} className={`min-h-11 rounded-xl border px-1 py-1 text-sm font-bold disabled:opacity-50 ${picked ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground'}`}>
                  Week {week}
                  {!ownWeeks && start !== null && <span className="block text-xs font-normal">{new Date(start + (week - 1) * 7 * DAY_MS).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</span>}
                </button>
              );
            })}
          </div>
          {kind.day && (kind.day === 'on' || draft.weeks.length > 0) && (
            <label className="mt-3 block text-sm font-semibold text-foreground">Which day?
              <select value={draft.day ?? ''} onChange={(e) => setDraft({ ...draft, day: e.target.value === '' ? null : Number(e.target.value) })} className="mt-1 block min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground sm:w-60">
                <option value="">Any day</option>
                {[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{DAYS[d]}</option>)}
              </select>
            </label>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={saving} className={MAIN_BUTTON} onClick={async () => { if (await onSave({ weeks: draft.weeks, day: kind.day === 'from' && !draft.weeks.length ? null : draft.day })) setDraft(null); }}>{saving ? 'Saving…' : 'Save'}</button>
            {draft.weeks.length > 0 && <button type="button" className={PLAIN_BUTTON} onClick={() => setDraft({ ...draft, weeks: [] })}>Clear weeks</button>}
            <button type="button" className={PLAIN_BUTTON} onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
