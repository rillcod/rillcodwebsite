'use client';

import { gapKind } from '@/lib/messages/ready';

const FIELD = 'mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-base font-normal text-foreground outline-none focus:border-primary';
export const askFor = (gap: string) => gap.charAt(0).toUpperCase() + gap.slice(1);

/** One box for each gap the system could not fill. */
export function GapFields({ gaps, values, onChange }: { gaps: readonly string[]; values: Record<string, string>; onChange: (gap: string, typed: string) => void }) {
  if (!gaps.length) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {gaps.map((gap) => {
        const kind = gapKind(gap);
        return (
          <label key={gap} className={`block text-sm font-semibold ${kind === 'long' ? 'sm:col-span-2' : ''}`}>{askFor(gap)}
            {kind === 'long' ? <textarea rows={3} className={FIELD} value={values[gap] ?? ''} onChange={(event) => onChange(gap, event.target.value)} />
              : <input type={kind} className={FIELD} value={values[gap] ?? ''} onChange={(event) => onChange(gap, event.target.value)} />}
          </label>
        );
      })}
    </div>
  );
}
