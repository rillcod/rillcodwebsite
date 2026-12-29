'use client';

import { useState } from 'react';
import type { SchoolFigures } from '@/lib/accountability/types';
import { BTN, CARD, FIELD, ResultBar, Section, TONE, learners, toneOf } from './look';

type Order = 'size' | 'score' | 'check' | 'results' | 'name';
const ORDERS: Record<Order, { label: string; by: (a: SchoolFigures, b: SchoolFigures) => number }> = {
  size: { label: 'Most learners first', by: (a, b) => b.here - a.here || b.check - a.check },
  score: { label: 'Lowest score first', by: (a, b) => (a.score ?? 101) - (b.score ?? 101) },
  check: { label: 'Most learners to check first', by: (a, b) => b.check - a.check },
  results: { label: 'Most results unfinished first', by: (a, b) => b.waiting + b.none - (a.waiting + a.none) },
  name: { label: 'By name', by: () => 0 },
};

const PARTS: Array<{ kind: SchoolFigures['kind']; title: string; about: string }> = [
  { kind: 'here', title: 'Learners are here this term', about: 'The bar is this term’s results only.' },
  { kind: 'check', title: 'Only last session’s names', about: 'No teacher has said who is still here, so there is nothing to count yet.' },
  { kind: 'empty', title: 'No learners this session', about: 'Partner schools with nobody here now.' },
  { kind: 'prospect', title: 'Not partners yet', about: 'Added, but not approved.' },
];

export default function SchoolsTab({ schools, search, setSearch, openSchool }: {
  schools: SchoolFigures[]; search: string; setSearch: (text: string) => void;
  openSchool: (id: string) => void;
}) {
  const [order, setOrder] = useState<Order>('size');
  const [kind, setKind] = useState<SchoolFigures['kind'] | ''>('');
  const q = search.trim().toLowerCase();
  const found = schools.filter((s) => (!kind || s.kind === kind) && (!q || `${s.name} ${s.city ?? ''} ${s.state ?? ''} ${s.teachers.join(' ')}`.toLowerCase().includes(q))).sort((a, b) => ORDERS[order].by(a, b) || a.name.localeCompare(b.name));
  return (
    <>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Find a school" placeholder="School, town or teacher" className={FIELD} />
        <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label="Which schools" className={FIELD}>
          <option value="">Every school ({schools.length})</option>
          {PARTS.map((part) => <option key={part.kind} value={part.kind}>{part.title} ({schools.filter((s) => s.kind === part.kind).length})</option>)}
        </select>
        <select value={order} onChange={(e) => setOrder(e.target.value as Order)} aria-label="Order of schools" className={FIELD}>
          {(Object.keys(ORDERS) as Order[]).map((key) => <option key={key} value={key}>{ORDERS[key].label}</option>)}
        </select>
      </div>
      {found.length === 0 && <p className={`${CARD} p-6 text-sm text-muted-foreground`}>No school matches. Try another word or choose every school.</p>}
      {PARTS.map((part) => {
        const list = found.filter((s) => s.kind === part.kind);
        if (!list.length) return null;
        return (
          <Section key={part.kind} title={`${part.title} (${list.length})`} about={part.about}>
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {list.map((s) => (
                <li key={s.id || 'none'} className={`${CARD} flex flex-col gap-3 p-4`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="break-words font-bold text-foreground">{s.name}</h3>
                      {(s.city || s.state) && <p className="text-xs text-muted-foreground">{[s.city, s.state].filter(Boolean).join(', ')}</p>}
                    </div>
                    {s.score !== null && <span className={`shrink-0 text-sm font-bold tabular-nums ${TONE[toneOf(s.score)]}`}>Score {s.score}</span>}
                  </div>
                  {part.kind !== 'prospect' && (
                    <p className="text-sm text-foreground">
                      {[s.here ? `${learners(s.here)} here` : null, s.left ? `${s.left} left` : null, s.classes ? `${s.classes} open class${s.classes === 1 ? '' : 'es'}` : null,
                        s.here ? `${s.reach} parent${s.reach === 1 ? '' : 's'} we can reach` : null].filter(Boolean).join(', ')}
                    </p>
                  )}
                  <ResultBar f={s} />
                  {s.teachers.length > 0 && <p className="break-words text-xs text-muted-foreground">Taught by {s.teachers.join(', ')}</p>}
                  {s.check > 0 && <p className="rounded-xl bg-sky-500/10 px-3 py-2 text-sm text-foreground">{s.check} from last session: still here, or left?</p>}
                  {s.todo.some((one) => !/not (checked|published)/.test(one)) && (
                    <ul className="flex flex-wrap gap-1.5">
                      {s.todo.filter((one) => !/not (checked|published)/.test(one)).map((one) => <li key={one} className="rounded-lg bg-amber-500/10 px-2 py-1 text-xs font-semibold text-amber-900 dark:text-amber-200">{one}</li>)}
                    </ul>
                  )}
                  {(s.here + s.check + s.left > 0 || s.classes > 0) && (
                    <button type="button" onClick={() => openSchool(s.id || 'none')} className={`${BTN} mt-auto w-full`}>Open this school</button>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        );
      })}
    </>
  );
}
