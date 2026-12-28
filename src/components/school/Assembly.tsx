'use client';

import type { ReactNode } from 'react';
import { Figure } from '@/components/school/Figure';
import { shortClass } from '@/lib/timetable/class-times';
import { BANDS, bandOf, classPicture, type BandKey, type SchoolLearner } from '@/lib/school/picture';

/** Checked for colour-blind readers on this navy; the order in each line and the counts say the same thing without colour. */
const COLOURS: Record<BandKey, string> = { top: '#C98500', good: '#3987E5', help: '#D95926', none: 'transparent' };

const Child = ({ band, ...place }: { band: BandKey; turn?: number; small?: boolean }) => <Figure colour={band === 'none' ? null : COLOURS[band]} {...place} />;

/** The whole school standing in its classes: one figure is one learner, best score first. */
export function Assembly({ school, sentence, learners, klass, band, onClass, onBand, tools, above }: {
  school: string; sentence: string; learners: readonly SchoolLearner[]; klass: string; band: BandKey | ''; tools: ReactNode; above?: ReactNode;
  onClass: (name: string) => void; onBand: (band: BandKey) => void;
}) {
  const classes = classPicture(learners);
  let turn = 0;
  return (
    <section aria-label="The whole school" className="overflow-hidden rounded-3xl border border-border bg-card text-foreground">
      <div className="space-y-4 p-5 sm:p-8">
        {above}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <p className="break-words text-base font-semibold text-muted-foreground">{school}</p>
            <h1 className="mt-1 max-w-[24ch] text-balance text-2xl font-bold leading-tight sm:text-4xl">{sentence}</h1>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 lg:max-w-sm lg:justify-end">{tools}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          {BANDS.map((b) => {
            const n = learners.filter((l) => bandOf(l.score) === b.key).length;
            return n === 0 ? null : (
              <button key={b.key} type="button" aria-pressed={band === b.key} onClick={() => onBand(b.key)}
                className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm font-semibold ${band === b.key ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted'}`}>
                <Child band={b.key} small /><span className="text-base font-bold tabular-nums">{n}</span>{b.name}
              </button>
            );
          })}
        </div>
      </div>
      <ul className="divide-y divide-border border-t border-border">
        {classes.map((c) => (
          <li key={c.name}>
            <button type="button" aria-pressed={klass === c.name} onClick={() => onClass(c.name)} className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-2 px-5 py-3.5 text-left sm:grid-cols-[13rem_minmax(0,1fr)_5rem] sm:px-8 ${klass === c.name ? 'bg-muted' : 'hover:bg-muted'}`}>
              <span className="min-w-0"><span className="block break-words font-semibold">{shortClass(c.name)}</span><span className="block text-sm text-muted-foreground">{c.learners} {c.learners === 1 ? 'learner' : 'learners'}</span></span>
              <span className="text-right sm:order-3">{c.average == null ? <span className="text-sm text-muted-foreground">No results</span> : <span className="text-2xl font-bold tabular-nums">{c.average}%</span>}</span>
              <span className="col-span-2 flex flex-wrap items-end gap-x-1 gap-y-1.5 sm:order-2 sm:col-span-1">
                {learners.filter((l) => l.className === c.name).sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).map((l) => <Child key={l.id} band={bandOf(l.score)} turn={turn++} />)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
