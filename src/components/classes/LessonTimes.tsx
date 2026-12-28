'use client';

import { useState } from 'react';
import { inOrder, WEEK, type Meeting } from '@/lib/timetable/class-times';

const FIELD = 'min-h-11 min-w-0 rounded-xl border border-border bg-background px-3 text-base text-foreground sm:text-sm';
const LINK = 'inline-flex min-h-11 items-center text-sm font-semibold text-primary';

/** The days and times a class meets: tap the days, then one time for all of them. Days with their own times are possible too. */
export function LessonTimes({ value, onChange, disabled }: { value: Meeting[]; onChange: (next: Meeting[]) => void; disabled?: boolean }) {
  const first = value[0];
  const alike = value.every((m) => m.start === first.start && m.end === first.end && (m.room ?? '') === (first.room ?? '')) && new Set(value.map((m) => m.day)).size === value.length;
  const [apart, setApart] = useState(false);
  const [time, setTime] = useState({ start: first?.start ?? '', end: first?.end ?? '', room: first?.room ?? '' });
  const each = value.length > 0 && (apart || !alike);
  const all = (change: Partial<typeof time>) => { setTime((old) => ({ ...old, ...change })); onChange(value.map((m) => ({ ...m, ...change }))); };
  const one = (at: number, change: Partial<Meeting>) => onChange(value.map((m, i) => (i === at ? { ...m, ...change } : m)));
  const shown = first ?? time;

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Days this class meets" className="grid grid-cols-7 gap-1 sm:max-w-md">
        {WEEK.map((day) => {
          const on = value.some((m) => m.day === day);
          return (
            <button key={day} type="button" disabled={disabled} aria-pressed={on} aria-label={day}
              onClick={() => onChange(on ? value.filter((m) => m.day !== day) : [...value, { day, start: shown.start, end: shown.end, room: shown.room ?? '' }].sort(inOrder))}
              className={`min-h-11 rounded-xl border text-sm font-semibold ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground hover:bg-muted'}`}>
              {day.slice(0, 3)}
            </button>
          );
        })}
      </div>
      {each ? value.map((m, i) => (
        <div key={i} className="grid grid-cols-2 gap-2 border-t border-border pt-3 sm:grid-cols-4">
          <label className="text-sm text-foreground">Day<select aria-label="Day" value={m.day} disabled={disabled} onChange={(e) => one(i, { day: e.target.value })} className={`${FIELD} mt-1 w-full`}>{WEEK.map((d) => <option key={d}>{d}</option>)}</select></label>
          <label className="text-sm text-foreground">Room<input value={m.room ?? ''} disabled={disabled} onChange={(e) => one(i, { room: e.target.value })} className={`${FIELD} mt-1 w-full`} /></label>
          <label className="text-sm text-foreground">Starts<input type="time" value={m.start} disabled={disabled} onChange={(e) => one(i, { start: e.target.value })} className={`${FIELD} mt-1 w-full`} /></label>
          <label className="text-sm text-foreground">Ends<input type="time" value={m.end} disabled={disabled} onChange={(e) => one(i, { end: e.target.value })} className={`${FIELD} mt-1 w-full`} /></label>
        </div>
      )) : value.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <label className="text-sm text-foreground">Starts<input type="time" value={shown.start} disabled={disabled} onChange={(e) => all({ start: e.target.value })} className={`${FIELD} mt-1 w-full`} /></label>
          <label className="text-sm text-foreground">Ends<input type="time" value={shown.end} disabled={disabled} onChange={(e) => all({ end: e.target.value })} className={`${FIELD} mt-1 w-full`} /></label>
          <label className="col-span-2 text-sm text-foreground sm:col-span-1">Room, if any<input value={shown.room ?? ''} disabled={disabled} onChange={(e) => all({ room: e.target.value })} className={`${FIELD} mt-1 w-full`} /></label>
        </div>
      )}
      {value.length > 0 && !disabled && (
        <div className="flex flex-wrap gap-x-5">
          {!each && <button type="button" className={LINK} onClick={() => setApart(true)}>{value.length > 1 ? 'The times are not the same each day' : 'Two lessons in one day'}</button>}
          {each && <button type="button" className={LINK} onClick={() => onChange([...value, { ...value[value.length - 1], start: '', end: '' }])}>Add another lesson</button>}
        </div>
      )}
    </div>
  );
}

/** Saves the times of one or more classes. Returns the words to show when some were not saved. */
export async function putLessonTimes(classes: Array<{ classId: string; meetings: Meeting[] }>): Promise<{ saved: string[]; problem: string | null }> {
  const res = await fetch('/api/class-times', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ classes }) });
  const json = await res.json().catch(() => ({}));
  return { saved: json.saved ?? [], problem: json.failed?.[0]?.error ?? (res.ok ? null : json.error ?? 'The time was not saved. Please try again.') };
}
