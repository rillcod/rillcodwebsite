import type { ReactNode } from 'react';
import Link from 'next/link';
import { WORTH, expected, pointsOf, resultsApart } from '@/lib/accountability/figures';
import type { Figures, LearnerRecords, SchoolFigures } from '@/lib/accountability/types';
import { ChevronDownIcon } from '@/lib/icons';
import { CARD, SplitBar, TONE, learners, toneOf } from './look';

const LINK = 'inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline';
const GOOD = 'bg-emerald-600', WAIT = 'bg-amber-500', BAD = 'bg-rose-500', INFO = 'bg-sky-600';
type Have = 'published' | 'reach' | 'placed';
const share = (have: number, of: number) => (of ? Math.round((have / of) * 100) : 0);
const points = (n: number) => String(Math.round(n * 10) / 10);

function Head({ label, have, of }: { label: string; have: number; of: number }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <h3 className="font-bold text-foreground">{label}</h3>
      <p className="shrink-0 text-right text-sm tabular-nums text-muted-foreground"><b className={`text-2xl leading-none ${TONE[toneOf(share(have, of))]}`}>{share(have, of)}%</b><span className="block text-xs">{have.toLocaleString()} of {of.toLocaleString()}</span></p>
    </div>
  );
}

/** One part of the score, split to the last learner, then school by school. */
function Part({ label, have, f, schools, bar, next, note, missing, schoolLink }: {
  label: string; have: Have; f: Figures; schools: SchoolFigures[]; bar: ReactNode; next: string; note?: string; missing?: string; schoolLink: (s: SchoolFigures) => string;
}) {
  const due = (s: Figures) => (have === 'published' ? expected(s) : s.here);
  const short = schools.filter((s) => s[have] < due(s)).sort((a, b) => due(b) - b[have] - (due(a) - a[have]) || a.name.localeCompare(b.name));
  return (
    <li className={`${CARD} flex flex-col gap-3 p-4`}>
      <Head label={label} have={f[have]} of={due(f)} />
      {bar}
      <p className="text-sm text-foreground"><b className="tabular-nums">{points(pointsOf(have, f))} of {WORTH[have]} points.</b> {next}</p>
      {note && <p className="rounded-xl bg-sky-500/10 p-3 text-sm text-foreground">{note}</p>}
      {missing && <Link href={missing} className={LINK}>See who is missing</Link>}
      {short.length > 0 && (
        <details className="group mt-auto rounded-xl border border-border">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
            {short.length} school{short.length === 1 ? '' : 's'} short<ChevronDownIcon aria-hidden className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <ul className="divide-y divide-border border-t border-border">
            {short.map((s) => (
              <li key={s.id}>
                <Link href={schoolLink(s)} className="block px-3 py-2.5 hover:bg-muted/50">
                  <span className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 break-words font-semibold text-primary">{s.name}</span><span className="shrink-0 tabular-nums text-foreground">{s[have]} of {due(s)}</span></span>
                  <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded bg-muted"><span className={`block h-full rounded ${GOOD}`} style={{ width: `${share(s[have], due(s))}%` }} /></span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

export default function TermBreakdown({ f, schools, records, peopleLink }: {
  f: Figures; schools: SchoolFigures[]; records: LearnerRecords | null;
  peopleLink: (family: 'current_term', missing?: string, school?: string) => string;
}) {
  if (!f.here) return <section className={`${CARD} p-4 text-sm text-foreground`}><h2 className="text-lg font-bold">This term</h2>Nobody has been checked yet, so there is nothing to count.</section>;
  const here = schools.filter((s) => s.here > 0);
  const at = (s: SchoolFigures) => (s.id ? s.name : 'none');
  const both = f.phone + f.email - f.reach;
  const gain = (n: number, part: Have) => points((n / (part === 'published' ? expected(f) : f.here)) * WORTH[part]);
  return (
    <details className="group/score space-y-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-end justify-between gap-4 [&::-webkit-details-marker]:hidden">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-lg font-bold text-foreground">The score, and how it is made<ChevronDownIcon aria-hidden className="h-5 w-5 shrink-0 transition-transform group-open/score:rotate-180" /></h2>
          <p className="text-sm text-muted-foreground">Only the {learners(f.here)} here this session. The three parts add up to the score.</p>
        </div>
        <p className={`shrink-0 text-right text-3xl font-bold tabular-nums ${TONE[toneOf(f.score ?? 0)]}`}>{f.score}<span className="block text-xs font-semibold text-muted-foreground">out of 100</span></p>
      </summary>
      <ul className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
        <Part label="Can see their result" have="published" f={f} note={resultsApart(f)} schools={here} schoolLink={(s) => peopleLink('current_term', s.waiting ? 'draft' : 'no_result', at(s))}
          bar={<SplitBar of={f.here} parts={[{ says: 'published', n: f.published, fill: GOOD }, { says: 'written, not published', n: f.waiting, fill: WAIT }, { says: 'no result yet', n: f.none, fill: BAD }, { says: 'joined after the term, none expected', n: f.fresh, fill: INFO }]} />}
          next={f.waiting ? `Publishing the ${f.waiting} already written adds ${gain(f.waiting, 'published')}.` : f.none ? `Writing the other ${f.none} adds ${gain(f.none, 'published')}.` : 'Everyone has one.'} />
        <Part label="Parent we can reach" have="reach" f={f} schools={here} schoolLink={(s) => peopleLink('current_term', 'no_contact', at(s))}
          missing={f.reach < f.here ? peopleLink('current_term', 'no_contact') : undefined}
          bar={<SplitBar of={f.here} parts={[{ says: 'phone and email', n: both, fill: GOOD }, { says: 'phone only', n: f.phone - both, fill: INFO }, { says: 'email only', n: f.email - both, fill: WAIT }, { says: 'neither', n: f.here - f.reach, fill: BAD }]} />}
          next={f.reach < f.here ? `Getting the other ${f.here - f.reach} adds ${gain(f.here - f.reach, 'reach')}.` : 'We can reach every parent.'} />
        <Part label="In a class" have="placed" f={f} schools={here} schoolLink={(s) => peopleLink('current_term', 'no_class', at(s))}
          missing={f.placed < f.here ? peopleLink('current_term', 'no_class') : undefined}
          bar={<SplitBar of={f.here} parts={[{ says: 'in a class', n: f.placed, fill: GOOD }, { says: 'with no class', n: f.here - f.placed, fill: BAD }]} />}
          next={f.placed < f.here ? `Placing the other ${f.here - f.placed} adds ${gain(f.here - f.placed, 'placed')}.` : 'Everyone is in a class.'} />
        {records && records.learners > 0 && (
          <li className={`${CARD} flex flex-col gap-3 p-4`}>
            <div><h3 className="font-bold text-foreground">Details on record</h3><p className="text-xs text-muted-foreground">Not part of the score. Teachers and families fill these in.</p></div>
            {([['Gender', records.blank.gender], ['Birthday', records.blank.birthday]] as const).map(([label, blank]) => (
              <div key={label}>
                <p className="mb-1.5 text-sm font-semibold text-foreground">{label}</p>
                <SplitBar of={records.learners} parts={[{ says: 'known', n: records.learners - blank, fill: GOOD }, { says: 'not known', n: blank, fill: BAD }]} />
              </div>
            ))}
          </li>
        )}
      </ul>
    </details>
  );
}
