'use client';

import type { ReactNode } from 'react';
import type { Answer } from '@/lib/school/answers';
import { classPicture, type SchoolPictureData, type TermPoint } from '@/lib/school/picture';
import { shortClass } from '@/lib/timetable/class-times';

/** One question an owner asks, the answer in a line, and the proof under it. */
export function Ask({ answer, wide = false, children, foot }: { answer: Answer; wide?: boolean; children?: ReactNode; foot?: ReactNode }) {
  return (
    <section className={`flex flex-col rounded-2xl border border-border bg-card p-5 sm:p-6 ${wide ? 'lg:col-span-2' : ''}`}>
      <h2 className="text-base font-semibold text-muted-foreground">{answer.ask}</h2>
      <p className="mt-1 max-w-[52ch] text-balance break-words text-xl font-bold leading-snug text-foreground">{answer.say}</p>
      {children && <div className="mt-4">{children}</div>}
      {foot && <div className="mt-auto flex flex-wrap gap-2 pt-4">{foot}</div>}
    </section>
  );
}

/** Each term as one column, with its own number on top. */
export function TermColumns({ terms }: { terms: readonly TermPoint[] }) {
  return (
    <ol aria-label="Average score in each term" className="flex items-end gap-3 sm:gap-6">
      {terms.map((t, i) => {
        const now = i === terms.length - 1;
        return (
          <li key={t.key} className="flex min-w-0 max-w-32 flex-1 flex-col items-center text-center" title={`${t.label}: ${t.average}% from ${t.learners} learners`}>
            <span aria-hidden className="flex h-44 w-full flex-col justify-end border-b border-border">
              <span className={`tabular-nums text-foreground ${now ? 'text-2xl font-bold' : 'text-lg font-semibold'}`}>{t.average}%</span>
              <span className={`mt-1 block w-full rounded-t ${now ? 'bg-blue-700 dark:bg-blue-400' : 'bg-blue-300 dark:bg-blue-800'}`} style={{ height: `${Math.max(2, Math.min(100, t.average)) * 0.78}%` }} />
            </span>
            <span className="sr-only">{t.average}%</span>
            <span className="mt-2 text-sm font-semibold leading-tight text-foreground">{t.label}</span>
            <span className="text-sm text-muted-foreground">{t.learners} learners</span>
          </li>
        );
      })}
    </ol>
  );
}

/** What was done, class by class, and the exams they wrote. Only what is on record is shown. */
export function Done({ data, onClass }: { data: SchoolPictureData; onClass: (name: string) => void }) {
  const { learners, activity } = data;
  const classes = classPicture(learners).map((c) => { const all = learners.filter((l) => l.className === c.name); return { ...c, exams: all.reduce((n, l) => n + l.exams, 0), works: all.reduce((n, l) => n + l.works, 0) }; });
  const exams = activity.exams > 0, works = activity.works > 0;
  return (
    <div className={`grid gap-6 ${activity.recent.length ? 'lg:grid-cols-2' : ''}`}>
      <div>
        <h3 className="mb-1 font-bold text-foreground">Class by class</h3>
        <ul className="-mx-2 divide-y divide-border">
          {classes.map((c) => (
            <li key={c.name}>
              <button type="button" onClick={() => onClass(c.name)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left hover:bg-muted/60">
                <span className="min-w-0"><span className="block break-words font-semibold text-foreground">{shortClass(c.name)}</span><span className="block text-sm text-muted-foreground">{[`${c.learners} learner${c.learners === 1 ? '' : 's'}`, `${c.scored} with results`, exams && c.exams ? `${c.exams} exam${c.exams === 1 ? '' : 's'}` : '', works && c.works ? `${c.works} class work` : ''].filter(Boolean).join(', ')}</span></span>
                <span className="shrink-0 text-lg font-bold tabular-nums text-foreground">{c.average == null ? '' : `${c.average}%`}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      {activity.recent.length > 0 && (
        <div>
          <h3 className="mb-1 font-bold text-foreground">Latest exams</h3>
          <ul className="divide-y divide-border">
            {activity.recent.map((e) => (
              <li key={e.id} className="flex min-h-14 items-center justify-between gap-3 py-2">
                <span className="min-w-0"><span className="block break-words font-semibold text-foreground">{e.title}</span><span className="block text-sm text-muted-foreground">{e.sat} wrote it{e.on ? `, ${new Date(`${e.on}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}` : ''}</span></span>
                <span className="shrink-0 text-lg font-bold tabular-nums text-foreground">{e.average == null ? '' : `${e.average}%`}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Attendance as ten seats, so 80% is eight seats taken. */
export function Seats({ percent }: { percent: number }) {
  return (
    <div role="img" aria-label={`${percent}% attendance`} className="grid max-w-md grid-cols-10 gap-1.5">
      {Array.from({ length: 10 }, (_, i) => {
        const full = Math.max(0, Math.min(1, percent / 10 - i));
        return <span key={i} className="relative block aspect-[4/5] overflow-hidden rounded-md bg-muted"><span className="absolute inset-x-0 bottom-0 block bg-blue-700 dark:bg-blue-400" style={{ height: `${full * 100}%` }} /></span>;
      })}
    </div>
  );
}
