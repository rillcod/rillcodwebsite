'use client';

import { recentSelectableSessions } from '@/lib/reports/academic-period';

export type ResultTerm = { term: string; period: string };

export const resultTermValue = (t: ResultTerm | null) => (t ? `${t.term}|${t.period}` : '');

/** One "which term's results?" control, shared by Card Studio and the student list. */
export function ResultTermPicker({ value, onChange, emptyLabel, className, busy }: {
  value: ResultTerm | null;
  onChange: (next: ResultTerm | null) => void;
  /** What the list shows when no term is picked. */
  emptyLabel: string;
  className?: string;
  busy?: boolean;
}) {
  const sessions = recentSelectableSessions(new Date(), 9);
  return (
    <select
      aria-label="Show students with a result in"
      aria-busy={busy || undefined}
      value={resultTermValue(value)}
      onChange={(e) => {
        const [term, period] = e.target.value.split('|');
        onChange(term && period ? { term, period } : null);
      }}
      className={className}
    >
      <option value="">{emptyLabel}</option>
      {sessions.map((s) => (
        <option key={s.label} value={`${s.termLabel}|${s.periodLabel}`}>
          Had a result in {s.termLabel} {s.periodLabel}
        </option>
      ))}
    </select>
  );
}
