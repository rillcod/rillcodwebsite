'use client';

/** Shared looks of the two steps of the term papers, so they read as one screen. */
export const SECTION_NAMES = {
  primary: 'Primary', junior_secondary: 'JSS', senior_secondary: 'SSS', secondary: 'Secondary',
} as const;

export const chip = (on: boolean) => `inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-4 py-2 text-sm font-bold transition-colors ${on
  ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted'}`;

export const QUIET = 'min-h-11 rounded-xl border border-border bg-background px-3 py-2 text-sm font-semibold text-foreground hover:bg-muted';

/** A link beside the figure it is about. */
export const INLINE = 'inline-flex min-h-11 items-center text-sm font-semibold text-primary underline underline-offset-4 hover:no-underline';

/** Where the person is: the list first, then the papers made from it. */
export function PaperSteps({ step, onGo }: { step: 1 | 2; onGo?: () => void }) {
  return (
    <ol className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-muted/40 p-1">
      {([[1, 'Learners and receipts'], [2, 'See and print']] as const).map(([n, label]) => (
        <li key={n}>
          <button
            type="button"
            aria-current={step === n ? 'step' : undefined}
            disabled={step !== n && !onGo}
            onClick={() => { if (step !== n) onGo?.(); }}
            className={`min-h-11 w-full rounded-lg px-3 py-2 text-sm font-bold ${step === n ? 'bg-card text-foreground shadow-sm ring-1 ring-border' : 'text-muted-foreground hover:text-foreground'}`}
          >
            {n}. {label}
          </button>
        </li>
      ))}
    </ol>
  );
}
