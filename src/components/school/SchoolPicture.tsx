'use client';

import type { ReactNode } from 'react';
import { BarList } from '@/components/charts/BarList';
import type { Band, Change, TermPoint } from '@/lib/school/picture';

const SHADES = ['bg-blue-900 dark:bg-blue-200', 'bg-blue-600 dark:bg-blue-400', 'bg-blue-300 dark:bg-blue-700', 'bg-slate-300 dark:bg-slate-600'];

export function PicturePart({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="break-inside-avoid rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h2 className="font-bold text-foreground">{title}</h2>
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      <div className="mt-3">{children}</div>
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
            <span className={`tabular-nums text-foreground ${now ? 'text-2xl font-bold' : 'text-lg font-semibold'}`}>{t.average}%</span>
            <span aria-hidden className="mt-1 flex h-36 w-full items-end border-b border-border">
              <span className={`block w-full rounded-t ${now ? 'bg-blue-700 dark:bg-blue-400' : 'bg-blue-300 dark:bg-blue-800'}`} style={{ height: `${Math.max(2, Math.min(100, t.average))}%` }} />
            </span>
            <span className="mt-2 text-sm font-semibold leading-tight text-foreground">{t.label}</span>
            <span className="text-sm text-muted-foreground">{t.learners} learners</span>
          </li>
        );
      })}
    </ol>
  );
}

/** All learners as one bar, cut into groups, with the groups named and counted below. */
export function BandBar({ bands, label }: { bands: readonly Band[]; label: string }) {
  const all = bands.reduce((n, b) => n + b.count, 0) || 1;
  return (
    <div>
      <div aria-hidden className="flex h-9 gap-0.5 overflow-hidden rounded-lg">
        {bands.map((b, i) => (b.count ? <span key={b.name} className={SHADES[i]} style={{ width: `${(b.count / all) * 100}%` }} title={`${b.name}: ${b.count}`} /> : null))}
      </div>
      <ul aria-label={label} className="mt-3 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
        {bands.map((b, i) => (
          <li key={b.name} className="flex items-center gap-2 text-sm">
            <span aria-hidden className={`h-3 w-3 shrink-0 rounded-sm ${SHADES[i]}`} />
            <span className="min-w-0 flex-1 text-foreground">{b.name}</span>
            <span className="font-bold tabular-nums text-foreground">{b.count}</span>
            <span className="w-10 text-right tabular-nums text-muted-foreground">{Math.round((b.count / all) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Facts({ facts }: { facts: Array<{ name: string; value: string; note: string }> }) {
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {facts.map((f) => (
        <div key={f.name} className="rounded-2xl border border-border bg-card p-4">
          <dt className="text-sm font-semibold text-muted-foreground">{f.name}</dt>
          <dd className="mt-1 text-3xl font-bold tabular-nums text-foreground">{f.value}</dd>
          <dd className="text-sm text-muted-foreground">{f.note}</dd>
        </div>
      ))}
    </dl>
  );
}

export function MovedUp({ change, nameOf }: { change: Change; nameOf: (id: string) => string | undefined }) {
  const rows = change.moved.flatMap((m) => { const name = nameOf(m.id); return name ? [{ ...m, name }] : []; }).slice(0, 5);
  if (!rows.length) return null;
  return (
    <PicturePart title="Moved up the most" note={`From ${change.from} to ${change.to}.`}>
      <BarList label="Learners who moved up the most" rows={rows.map((r) => ({ key: r.id, label: r.name, value: r.by, says: `up ${r.by}, now ${r.now}%` }))} />
    </PicturePart>
  );
}
