'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { resultsApart } from '@/lib/accountability/figures';
import { schoolTree, type Branch, type Level } from '@/lib/accountability/school-tree';
import type { ClassFigures, Person, SchoolFigures } from '@/lib/accountability/types';
import { resultWord } from '@/lib/classes/class-list';
import { ChevronDownIcon } from '@/lib/icons';
import { BTN, CARD, FIELD, ResultBar, TONE, Tile, learners, toneOf } from './look';

const LINK = 'inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline';
const RESULT = { Published: ['Published', TONE.good], Draft: ['Not published', TONE.warn], None: ['No result yet', TONE.bad] } as const;

const counts = (b: Branch) => [b.f.here ? `${b.f.here} here` : '', b.f.check ? `${b.f.check} to check` : ''].filter(Boolean).join(', ');

function Learner({ p, school }: { p: Person; school: string }) {
  const has = resultWord(p.reports_published, p.reports_draft), [word, tone] = RESULT[has];
  const reach = p.has_parent_contact || p.has_parent_email;
  return (
    <li>
      <Link href={`/dashboard/records?${new URLSearchParams({ type: 'Student', q: p.full_name ?? '', ...(school && { school }) })}`} className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-0.5 px-3 py-2 text-sm hover:bg-muted/50">
        <span className="min-w-0 break-words font-medium text-foreground">{p.full_name || 'No name'}</span>
        {p.group === 'check' ? <span className="flex flex-wrap gap-x-3 text-xs font-semibold"><span className={TONE.warn}>Not checked yet</span>{has !== 'None' && <span className={tone}>{has === 'Published' ? 'Result published' : 'Result not published'}</span>}</span> : (
          <span className="flex flex-wrap gap-x-3 text-xs font-semibold"><span className={tone}>{word}</span>{!reach && <span className="text-muted-foreground">No parent contact</span>}</span>
        )}
      </Link>
    </li>
  );
}

function SectionLinks({ b }: { b: Branch }) {
  if (!b.section) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-4 px-3 text-xs text-muted-foreground">
      <span>{b.section.teacher ? `Taught by ${b.section.teacher}` : 'No teacher yet'}</span>
      <Link href={`/dashboard/classes/${b.section.id}`} className={LINK}>Open it</Link>
      {b.f.check > 0 && <Link href={`/dashboard/classes/${b.section.id}?operation=roster`} className={LINK}>Check who is here</Link>}
    </p>
  );
}

/** One school, opened step by step: class, section, learner. */
export default function SchoolExplorer({ school: s, people, classes, learnersLink, back, moveUp, busy }: {
  school: SchoolFigures; people: Person[]; classes: ClassFigures[]; learnersLink: string; back: () => void; moveUp: () => void; busy: boolean;
}) {
  const [first, setFirst] = useState<Level>('class');
  const [find, setFind] = useState('');
  const q = find.trim().toLowerCase();
  const { tree, left, empty } = useMemo(() => schoolTree(q ? people.filter((p) => (p.full_name ?? '').toLowerCase().includes(q)) : people, s.id, first, classes), [people, s.id, first, classes, q]);
  const filter = s.id ? s.name : 'none';
  return (
    <div className="space-y-4">
      <button type="button" onClick={back} className={LINK}>Back to every school</button>
      <section className={`${CARD} space-y-4 p-4 sm:p-5`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="break-words text-xl font-bold text-foreground">{s.name}</h2>
            <p className="break-words text-sm text-muted-foreground">{[[s.city, s.state].filter(Boolean).join(', '), s.teachers.length ? `Taught by ${s.teachers.join(', ')}` : 'No teacher yet'].filter(Boolean).join('. ')}</p>
          </div>
          {s.score !== null && <p className={`shrink-0 text-right text-3xl font-bold tabular-nums ${TONE[toneOf(s.score)]}`}>{s.score}<span className="block text-xs font-semibold text-muted-foreground">out of 100</span></p>}
        </div>
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <Tile value={s.here} label="Here" tone="good" />
          <Tile value={s.check} label="Not checked" tone={s.check ? 'warn' : 'plain'} />
          <Tile value={s.left} label="Left" />
        </div>
        {s.here > 0 && <><ResultBar f={s} /><p className="text-sm text-foreground">{s.reach} of {s.here} parents we can reach.</p></>}
        {resultsApart(s) && <p className="rounded-xl bg-sky-500/10 p-3 text-sm text-foreground">{resultsApart(s)}</p>}
        <div className="flex flex-wrap gap-2">
          <Link href={learnersLink} className={BTN}>Learners on People</Link>
          {s.classes > 0 && <Link href={`/dashboard/classes?school=${encodeURIComponent(s.name)}`} className={BTN}>Classes page</Link>}
          {s.here > 0 && s.id && <button type="button" disabled={busy} onClick={moveUp} className={BTN}>{busy ? 'Looking…' : 'Move classes up'}</button>}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[auto_minmax(0,1fr)]">
        <div role="group" aria-label="Open the school by" className="grid grid-cols-2 gap-1.5">
          {([['class', 'By class'], ['section', 'By section']] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={first === id} onClick={() => setFirst(id)} className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${first === id ? 'bg-primary/15 text-primary ring-1 ring-primary/40' : 'bg-muted/50 text-foreground hover:bg-muted'}`}>{label}</button>
          ))}
        </div>
        <input value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a learner in this school" placeholder="Find a learner" className={FIELD} />
      </div>

      {tree.length === 0 && <p className={`${CARD} p-4 text-sm text-foreground`}>{q ? 'No learner here has that name.' : 'No learners this session.'}</p>}
      <ul className="space-y-2">
        {tree.map((b) => (
          <li key={`${first}-${b.key}-${q ? 'found' : ''}`}>
            <details open={Boolean(q)} className={`${CARD} group/one overflow-hidden`}>
              <summary className="relative grid cursor-pointer list-none grid-cols-1 gap-2 p-4 pr-12 sm:grid-cols-2 sm:items-center [&::-webkit-details-marker]:hidden">
                <span className="min-w-0">
                  <span className="min-w-0"><span className="block break-words font-bold text-foreground">{b.label}</span><span className="block text-sm text-muted-foreground">{counts(b)}</span></span>
                  <ChevronDownIcon aria-hidden className="absolute right-4 top-5 h-5 w-5 text-muted-foreground transition-transform group-open/one:rotate-180" />
                </span>
                <ResultBar f={b.f} />
              </summary>
              <div className="space-y-2 border-t border-border bg-muted/30 p-2 sm:p-3">
                <SectionLinks b={b} />
                {b.inside.map((i) => (
                  <details key={i.key} open={Boolean(q) || b.inside.length === 1} className="group/two overflow-hidden rounded-xl border border-border bg-card">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
                      <span className="min-w-0"><b className="break-words text-foreground">{i.label}</b> <span className="text-muted-foreground">{counts(i)}</span></span>
                      <ChevronDownIcon aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open/two:rotate-180" />
                    </summary>
                    <div className="border-t border-border"><SectionLinks b={i} /><ul className="divide-y divide-border">{i.people.map((p) => <Learner key={p.id} p={p} school={filter} />)}</ul></div>
                  </details>
                ))}
              </div>
            </details>
          </li>
        ))}
      </ul>
      {!q && empty.length > 0 && <p className="text-sm text-muted-foreground">Open sections with nobody in them: {empty.map((c) => c.name).join('; ')}.</p>}
      {!q && left > 0 && <p className="text-sm text-muted-foreground">{learners(left)} left, not listed here. <Link href={`/dashboard/records?${new URLSearchParams({ type: 'Student', family: 'gone', school: filter })}`} className={LINK}>See who left</Link></p>}
    </div>
  );
}
