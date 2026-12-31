import type { TermAverage } from '@/lib/reports/term-averages';

/** One bar for each term, oldest first, so it is easy to see if scores go up or down. */
export function ScoresByTerm({ title, note, rows }: { title: string; note?: string; rows: TermAverage[] }) {
  const terms = rows.filter((row) => row.Overall != null);
  if (!terms.length) return null;
  return (
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h2 className="text-base font-bold text-foreground">{title}</h2>
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      <ul className="mt-3 space-y-3">
        {terms.map((row) => (
          <li key={row.term}>
            <p className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-semibold text-foreground">{row.term.replace(' · ', ' ')}</span>
              <span className="font-bold tabular-nums text-foreground">{row.Overall}%</span>
            </p>
            <div aria-hidden className="mt-1 h-3 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(1, Math.min(100, row.Overall ?? 0))}%` }} /></div>
            {(row.Theory != null || row.Practical != null) && (
              <p className="mt-1 text-sm text-muted-foreground">{[row.Theory != null && `Written ${row.Theory}%`, row.Practical != null && `Practical ${row.Practical}%`].filter(Boolean).join(', ')}</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
