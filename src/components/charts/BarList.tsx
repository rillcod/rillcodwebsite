import type { ReactNode } from 'react';

export type BarRow = { key: string; label: ReactNode; value: number; /** Drawn against this; the largest value when left out. */ of?: number; says: string; onOpen?: () => void; on?: boolean };

/**
 * Amounts side by side in one colour, each with its number written beside it, so it reads
 * the same on a phone, on paper and for somebody who cannot tell colours apart.
 */
export function BarList({ rows, label }: { rows: readonly BarRow[]; label: string }) {
  const most = Math.max(...rows.map((r) => r.of ?? r.value), 1);
  return (
    <ul aria-label={label} className="space-y-1">
      {rows.map((row) => {
        const share = Math.max(0, Math.min(100, (row.value / (row.of || most)) * 100));
        const body = (
          <>
            <span className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 break-words font-semibold text-foreground">{row.label}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">{row.says}</span>
            </span>
            <span aria-hidden className="mt-1 block h-2.5 overflow-hidden rounded bg-muted print:border print:border-border">
              <span className="block h-full rounded bg-blue-700 dark:bg-blue-400" style={{ width: `${row.value > 0 ? Math.max(share, 1) : 0}%` }} />
            </span>
          </>
        );
        return (
          <li key={row.key}>
            {row.onOpen
              ? <button type="button" onClick={row.onOpen} aria-pressed={row.on} className={`block min-h-11 w-full rounded-lg px-2 py-1.5 text-left hover:bg-muted/60 ${row.on ? 'bg-muted' : ''}`}>{body}</button>
              : <div className="px-2 py-1.5">{body}</div>}
          </li>
        );
      })}
    </ul>
  );
}
