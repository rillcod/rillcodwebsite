'use client';

import { CHECKS, type Check } from '@/lib/teachers/checks';

/** What the office has checked about this teacher. Ticking one asks only for the day. */
export function TeacherChecks({ value, onChange, field }: { value: Check[]; onChange: (next: Check[]) => void; field: string }) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-foreground">Safety checks ({value.length} of {CHECKS.length})</legend>
      <p className="text-sm text-muted-foreground">Tick only what was really done. Families of an online class read a check when every teacher of that class has it.</p>
      <div className="divide-y divide-border rounded-xl border border-border">
        {CHECKS.map((c) => {
          const on = value.find((v) => v.kind === c.kind);
          const put = (part: Partial<Check>) => onChange(value.map((v) => (v.kind === c.kind ? { ...v, ...part } : v)));
          return (
            <div key={c.kind} className="px-3 py-2">
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-foreground">
                <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={!!on} onChange={(e) => onChange(e.target.checked ? [...value, { kind: c.kind, done_on: today, note: '' }] : value.filter((v) => v.kind !== c.kind))} />
                {c.office}
              </label>
              {on && <div className="grid gap-2 pb-2 pl-8 sm:grid-cols-[11rem_minmax(0,1fr)]">
                <input type="date" aria-label={`Day: ${c.office}`} max={today} value={on.done_on} onChange={(e) => put({ done_on: e.target.value })} className={field} />
                <input aria-label={`Note: ${c.office}`} placeholder="Note for the office only (if you want)" maxLength={500} value={on.note} onChange={(e) => put({ note: e.target.value })} className={field} />
              </div>}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
