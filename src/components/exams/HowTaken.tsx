'use client';

/** The one difference between exams: do learners answer on a screen or on paper? Everything after that is the same. */
export function HowTaken({ paper, onChange, disabled }: { paper: boolean; onChange: (paper: boolean) => void; disabled?: boolean }) {
  const look = (on: boolean) => `min-h-11 flex-1 rounded-xl border px-3 py-2 text-left text-sm font-bold disabled:opacity-60 ${on ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-border bg-card text-foreground hover:border-emerald-600'}`;
  return (
    <fieldset disabled={disabled} className="rounded-xl border border-border bg-muted/20 p-3">
      <legend className="px-1 text-sm font-bold text-foreground">How will learners answer?</legend>
      <div className="flex gap-2">
        <button type="button" aria-pressed={!paper} onClick={() => onChange(false)} className={look(!paper)}>On a screen</button>
        <button type="button" aria-pressed={paper} onClick={() => onChange(true)} className={look(paper)}>On paper</button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {paper ? 'Print the questions, then type each learner’s mark on the exam page.' : 'The system times the exam and marks the choices. You can still type a mark for a learner who wrote on paper.'}
      </p>
    </fieldset>
  );
}
