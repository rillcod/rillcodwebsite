'use client';

export type HereFilter = 'here' | 'check' | 'left' | 'all';
type Stands = { session_status?: string | null; sessionStatus?: string | null };

/** The same answer the server gives, put into the three groups people understand. */
export function hereOf(person: Stands): Exclude<HereFilter, 'all'> {
  const status = person.session_status ?? person.sessionStatus;
  return status === 'confirmed_current' ? 'here' : status === 'withdrawn' ? 'left' : 'check';
}

export function countHere(people: readonly Stands[]): Record<HereFilter, number> {
  const sum = { here: 0, check: 0, left: 0, all: people.length };
  for (const person of people) sum[hereOf(person)] += 1;
  return sum;
}

const CARDS: Array<[HereFilter, string, string, string]> = [
  ['here', 'Here this year', 'In class this school year', 'border-emerald-500/40 bg-emerald-500/10'],
  ['check', 'Not checked yet', 'From last year. Nobody has said if they are back', 'border-amber-500/40 bg-amber-500/10'],
  ['left', 'Left', 'Taken off a class, or their programme ended', 'border-rose-500/30 bg-rose-500/10'],
  ['all', 'Everyone', 'The three numbers added together', 'border-border bg-card'],
];

/** Who is with us this school year. The first three always add up to the last, so no number is a mystery. */
export function WhoIsHere({ counts, value, onChange }: { counts: Record<HereFilter, number>; value: HereFilter | null; onChange: (value: HereFilter) => void }) {
  return (
    <div role="group" aria-label="Learners this school year" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {CARDS.map(([key, label, means, tone]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}
          className={`min-h-11 rounded-2xl border p-3 text-left text-foreground ${tone} ${value === key ? 'ring-2 ring-primary' : 'hover:border-primary/50'}`}>
          <span className="block text-2xl font-bold tabular-nums">{counts[key].toLocaleString('en-GB')}</span>
          <span className="block text-sm font-bold">{label}</span>
          <span className="block text-xs text-muted-foreground">{means}</span>
        </button>
      ))}
    </div>
  );
}
