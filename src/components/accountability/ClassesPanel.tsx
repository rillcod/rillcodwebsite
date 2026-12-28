'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { ClassFigures } from '@/lib/accountability/types';
import { CARD, FIELD, ResultBar, learners } from './look';

export type ClassWant = 'all' | 'missing' | 'waiting' | 'check';
const SHOWS: Record<ClassWant, { label: string; test: (c: ClassFigures) => boolean }> = {
  all: { label: 'All open classes', test: () => true },
  missing: { label: 'Someone has no result yet', test: (c) => c.none > 0 },
  waiting: { label: 'Results not published', test: (c) => c.waiting > 0 },
  check: { label: 'Learners not checked yet', test: (c) => c.check > 0 },
};

type Order = 'school' | 'check' | 'none' | 'waiting' | 'here';
const ORDERS: Record<Order, string> = { school: 'By school', here: 'Most learners first', none: 'Most without a result first', waiting: 'Most not published first', check: 'Most to check first' };

export default function ClassesPanel({ classes, want, setWant }: { classes: ClassFigures[]; want: ClassWant; setWant: (want: ClassWant) => void }) {
  const [school, setSchool] = useState('');
  const [order, setOrder] = useState<Order>(want === 'missing' ? 'none' : want === 'waiting' || want === 'check' ? want : 'school');
  const schools = [...new Map(classes.map((c) => [c.school_id ?? '', c.school ?? 'No school'])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const list = classes.filter((c) => (!school || (c.school_id ?? '') === school) && SHOWS[want].test(c)).sort((a, b) => (order === 'school' ? 0 : b[order] - a[order]));
  const sum = (key: 'here' | 'check') => list.reduce((total, c) => total + c[key], 0);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <select aria-label="Which classes" value={want} onChange={(e) => setWant(e.target.value as ClassWant)} className={FIELD}>
          {(Object.keys(SHOWS) as ClassWant[]).map((key) => <option key={key} value={key}>{SHOWS[key].label} ({classes.filter(SHOWS[key].test).length})</option>)}
        </select>
        <select aria-label="School" value={school} onChange={(e) => setSchool(e.target.value)} className={FIELD}>
          <option value="">Every school</option>
          {schools.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <select aria-label="Order of classes" value={order} onChange={(e) => setOrder(e.target.value as Order)} className={FIELD}>
          {(Object.keys(ORDERS) as Order[]).map((key) => <option key={key} value={key}>{ORDERS[key]}</option>)}
        </select>
      </div>
      <p className="text-sm text-muted-foreground">{list.length} class{list.length === 1 ? '' : 'es'}, {learners(sum('here'))} here{sum('check') ? `, ${sum('check')} not checked yet` : ''}.</p>
      {list.length > 0 && (
        <ul className={`${CARD} divide-y divide-border overflow-hidden`}>
          {list.map((c) => (
            <li key={c.id} className="grid grid-cols-1 gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] lg:items-center">
              <div className="min-w-0">
                <Link href={`/dashboard/classes/${c.id}`} className="break-words font-semibold text-foreground hover:text-primary hover:underline">{c.name}</Link>
                <p className="break-words text-xs text-muted-foreground">{[c.school ?? 'No school', c.teacher ?? 'No teacher yet'].join(', ')}</p>
              </div>
              <div>{c.here > 0 ? <ResultBar f={c} /> : <p className="text-sm text-muted-foreground">Nobody is here yet.</p>}</div>
              <div className="flex flex-wrap items-center gap-3 lg:justify-end">
                <span className="text-sm font-semibold text-foreground">{learners(c.here)}</span>
                {c.check > 0 && (
                  <Link href={`/dashboard/classes/${c.id}?operation=roster`} className="inline-flex min-h-11 items-center rounded-xl bg-amber-500/10 px-3 text-sm font-semibold text-amber-900 hover:bg-amber-500/20 dark:text-amber-200">Check {c.check}</Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
