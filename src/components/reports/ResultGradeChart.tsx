'use client';

import { gradeSpread, type GradeBand } from '@/lib/reports/grade-spread';

// Fixed class names: Tailwind only builds the ones it can read here.
const COLOUR: Record<GradeBand, string> = {
  A1: 'from-emerald-600 to-emerald-400',
  'B2-B3': 'from-teal-600 to-teal-400',
  'C4-C6': 'from-sky-600 to-sky-400',
  D7: 'from-amber-600 to-amber-400',
  // The theme draws its named oranges in the brand blue.
  E8: 'from-[#c2410c] to-[#fb923c]',
  F9: 'from-rose-600 to-rose-400',
};

const barName = (key: GradeBand) => key.replace('-', ' to ');

/**
 * How the learners in the list did. It follows the class, school and search chosen beside
 * it, and tapping a bar shows only those learners.
 */
export function ResultGradeChart({
  learnerIds,
  reports,
  title,
  chosen,
  onChoose,
  incomplete = false,
}: {
  learnerIds: readonly string[];
  reports: Readonly<Record<string, any>>;
  /** What the bars are about, such as "First Term 2026/2027". */
  title: string;
  chosen: GradeBand | null;
  onChoose: (band: GradeBand | null) => void;
  /** Some reports did not load, so the bars would be wrong. */
  incomplete?: boolean;
}) {
  const spread = gradeSpread(learnerIds, reports);
  const tallest = Math.max(1, ...spread.bars.map((bar) => bar.count));
  const picked = spread.bars.find((bar) => bar.key === chosen);

  return (
    <section aria-label="Grades" className="rounded-xl border border-border bg-card p-3.5 shadow-sm">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold text-foreground">Grades</h2>
        <p className="truncate text-xs text-muted-foreground">{title}</p>
      </div>

      {incomplete ? (
        <p className="mt-2 text-sm leading-6 text-muted-foreground">The chart comes back when all the grades have loaded.</p>
      ) : spread.graded === 0 ? (
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {learnerIds.length === 0 ? 'No learners to show here.' : 'No grades here yet. The bars fill up as results are written.'}
        </p>
      ) : (
        <>
          <dl className="mt-2.5 grid grid-cols-3 gap-2 text-center">
            {[
              ['Average', spread.average == null ? '–' : `${spread.average}%`],
              ['50% or more', `${Math.round((spread.passed / spread.graded) * 100)}%`],
              ['Graded', String(spread.graded)],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col-reverse rounded-lg bg-muted/60 px-1 py-1.5">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-lg font-bold leading-6 text-foreground">{value}</dd>
              </div>
            ))}
          </dl>

          <div className="mt-3 flex gap-1.5">
            {spread.bars.map((bar) => {
              const on = chosen === bar.key;
              return (
                <button
                  key={bar.key}
                  type="button"
                  disabled={bar.count === 0 && !on}
                  aria-pressed={on}
                  aria-label={`${barName(bar.key)}, ${bar.range}: ${bar.count} ${bar.count === 1 ? 'learner' : 'learners'}`}
                  title={`${barName(bar.key)}: ${bar.range}`}
                  onClick={() => onChoose(on ? null : bar.key)}
                  className={`flex min-w-0 flex-1 flex-col items-center rounded-lg px-0.5 pb-1 pt-1 transition-colors enabled:hover:bg-muted ${on ? 'bg-muted ring-2 ring-primary' : ''}`}
                >
                  <span className="flex h-28 w-full flex-col items-center justify-end">
                    <span className={`text-sm font-bold leading-5 ${bar.count ? 'text-foreground' : 'text-muted-foreground/60'}`}>{bar.count}</span>
                    <span
                      className={`w-full max-w-12 rounded-t-md bg-gradient-to-t transition-[height] duration-300 ${COLOUR[bar.key]} ${chosen && !on ? 'opacity-40' : ''}`}
                      style={{ height: bar.count ? Math.max(4, Math.round((bar.count / tallest) * 88)) : 0 }}
                    />
                  </span>
                  <span className="mt-0 w-full border-t border-border pt-1 text-center text-xs font-bold text-foreground">{bar.key.replace('-', '–')}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-2 flex min-h-8 items-center justify-between gap-2 text-xs leading-5 text-muted-foreground">
            {picked ? (
              <>
                <span>
                  Showing {picked.count} with {barName(picked.key)} ({picked.range})
                </span>
                <button type="button" onClick={() => onChoose(null)} className="min-h-8 shrink-0 px-1 font-bold text-primary hover:underline">
                  Show all
                </button>
              </>
            ) : (
              <span>
                {spread.waiting > 0 ? `${spread.waiting} not graded yet. ` : 'Everyone is graded. '}Tap a bar to see who.
              </span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
