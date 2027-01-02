'use client';

import type { Place } from '@/lib/special-programs/small-group';

/** One small choice that changes every price on the page. The first answer is worked out from the phone number or the clock. */
export function WhereYouLive({ place, onChange }: { place: Place; onChange: (place: Place) => void }) {
  return (
    <label className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
      Prices for families in
      <select value={place} onChange={(e) => onChange(e.target.value as Place)} className="min-h-11 rounded-lg border border-border bg-background px-3 text-sm font-semibold text-foreground">
        <option value="nigeria">Nigeria</option>
        <option value="uk">the UK</option>
        <option value="abroad">another country</option>
      </select>
    </label>
  );
}
