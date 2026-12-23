'use client';

import { useState } from 'react';
import { savePlan, type Scheme } from '@/components/curriculum/TermSchemeView';
import type { TermActivity, TermActivityKind } from '@/lib/academic/school-programme-standing';

const DATES: Array<[TermActivityKind, string]> = [
  ['first_test', 'First Test'], ['midterm', 'Midterm break'], ['second_test', 'Second Test'], ['examination', 'Examination'],
];
const FIELD = 'min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground sm:text-sm';
const BUTTON = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50';

/** The office sets when a class starts and when its tests are. Saved on the class plan. */
export function SchemeDatesForm({ scheme, others, onClose, onSaved }: {
  scheme: Scheme; others: Scheme[]; onClose: () => void; onSaved: () => void;
}) {
  const staff = scheme.staff!;
  const [start, setStart] = useState(staff.start ?? '');
  const [dates, setDates] = useState<Record<string, { start: string; end: string }>>(() =>
    Object.fromEntries((scheme.dates ?? []).map((date) => [date.kind, { start: date.start, end: date.end }])));
  const [everyClass, setEveryClass] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (kind: string, part: 'start' | 'end', value: string) => setDates((all) => {
    const now = { ...(all[kind] ?? { start: '', end: '' }), [part]: value };
    if (part === 'start' && (!now.end || now.end < value)) now.end = value;
    return { ...all, [kind]: now };
  });

  const save = async () => {
    const chosen = DATES.filter(([kind]) => dates[kind]?.start).map(([kind, label]): TermActivity => ({
      kind, label, start: dates[kind].start, end: dates[kind].end || dates[kind].start,
    }));
    const wrong = chosen.find((row) => row.end < row.start || row.start < start);
    if (!start) return setProblem('Choose the first day of class.');
    if (wrong) return setProblem(`Check the ${wrong.label} dates. They must come after the first day of class, with the last day not before the first.`);
    const known = new Set<string>(DATES.map(([kind]) => kind));
    setSaving(true);
    const results: Array<[Scheme, string | null]> = [];
    for (const item of [scheme, ...(everyClass ? others : [])]) {
      // Dates this form does not show, such as a public holiday, are kept.
      const kept = (item.dates ?? []).filter((date) => !known.has(date.kind)).map(({ kind, label, start: from, end }) => ({ kind, label, start: from, end }));
      results.push([item, await savePlan(item.id, { term_start: start, plan_data: { term_activities: [...chosen, ...kept] } })]);
    }
    setSaving(false);
    const missed = results.filter(([, error]) => error);
    if (!missed.length) return onSaved();
    setProblem(results.length === 1 ? missed[0][1] : `Not saved for ${missed.map(([item]) => item.className).join(', ')}. ${missed[0][1]}`);
  };

  return (
    <form className="space-y-4 rounded-xl border border-border bg-background/50 p-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <label className="block max-w-xs space-y-1 font-medium">First day of class
        <input type="date" value={start} min={staff.termStart ?? undefined} max={staff.termEnd ?? undefined} onChange={(e) => setStart(e.target.value)} className={FIELD} />
      </label>
      {DATES.map(([kind, label]) => (
        <fieldset key={kind} className="grid grid-cols-2 gap-3 sm:max-w-md">
          <legend className="mb-1 font-medium">{label}</legend>
          <label className="space-y-1 text-muted-foreground">From
            <input type="date" value={dates[kind]?.start ?? ''} min={start || undefined} max={staff.termEnd ?? undefined} onChange={(e) => set(kind, 'start', e.target.value)} className={FIELD} />
          </label>
          <label className="space-y-1 text-muted-foreground">To
            <input type="date" value={dates[kind]?.end ?? ''} min={dates[kind]?.start || start || undefined} max={staff.termEnd ?? undefined} onChange={(e) => set(kind, 'end', e.target.value)} className={FIELD} />
          </label>
        </fieldset>
      ))}
      <p className="leading-6 text-muted-foreground">Leave a date empty if it is not fixed yet. All the week dates move with the first day of class.</p>
      {others.length > 0 && (
        <label className="flex min-h-11 items-center gap-3 font-medium">
          <input type="checkbox" checked={everyClass} onChange={(e) => setEveryClass(e.target.checked)} className="h-5 w-5" />
          Use these dates for all {others.length + 1} classes in this school
        </label>
      )}
      {problem && <p role="alert" className="font-semibold text-rose-900 dark:text-rose-100">{problem}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{saving ? 'Saving…' : 'Save dates'}</button>
        <button type="button" onClick={onClose} className={BUTTON}>Cancel</button>
      </div>
    </form>
  );
}
