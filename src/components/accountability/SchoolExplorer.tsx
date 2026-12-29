'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { emptySections, fits, inPlainWords, inScope, learnerTree, SHOWS, type Branch, type Level, type Scope, type Show } from '@/lib/accountability/school-tree';
import { countFigures } from '@/lib/accountability/figures';
import type { ClassFigures, Person, SchoolFigures } from '@/lib/accountability/types';
import { resultWord } from '@/lib/classes/class-list';
import { ChevronDownIcon } from '@/lib/icons';
import LearnerStory from './LearnerStory';
import { BTN, CARD, FIELD, ResultBar, TONE, learners, toneOf } from './look';

const LINK = 'inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline';
const RESULT = { Published: ['Published', TONE.good], Draft: ['Written, not published', TONE.warn], None: ['No result yet', TONE.bad] } as const;
const NOW = ['here', 'published', 'waiting', 'none', 'contact'] as const;
/** A short list is opened at once. A long one is opened piece by piece. */
const SHORT = 30;

function Learner({ p }: { p: Person }) {
  const [open, setOpen] = useState(false);
  const [word, tone] = RESULT[resultWord(p.reports_published, p.reports_draft)];
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted/50">
        <span className="min-w-0">
          <span className="block break-words font-medium text-foreground">{p.full_name || 'No name'}</span>
          <span className="flex flex-wrap gap-x-3 text-xs font-semibold">
            {p.group === 'check' ? <span className={TONE.warn}>Still here, or left?</span> : <><span className={tone}>{word}</span>{!p.has_parent_contact && !p.has_parent_email && <span className="text-muted-foreground">No parent contact</span>}</>}
          </span>
        </span>
        <ChevronDownIcon aria-hidden className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <LearnerStory p={p} />}
    </li>
  );
}

function SectionLinks({ b, show }: { b: Branch; show: Show }) {
  if (!b.section) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-4 px-3 text-sm text-muted-foreground">
      <span>{b.section.teacher ? `Taught by ${b.section.teacher}` : 'No teacher yet'}</span>
      <Link href={`/dashboard/classes/${b.section.id}${show === 'check' ? '?operation=roster' : ''}`} className={LINK}>{show === 'check' ? 'Say who is still here' : 'Open the class'}</Link>
    </p>
  );
}

/** Any number on this page, opened to the children behind it: school, section, child, and what happened to that child. */
export default function SchoolExplorer({ termsLink, school: s, teacher, scope, show, setShow, people, classes, back, moveUp, busy }: {
  /** The same school or teacher, in every year and term. */
  termsLink: string; school?: SchoolFigures; teacher?: string; scope: Scope; show: Show; setShow: (show: Show) => void; people: Person[]; classes: ClassFigures[]; back: () => void; moveUp: () => void; busy: boolean;
}) {
  const [first, setFirst] = useState<Level>('section');
  const [find, setFind] = useState('');
  const q = find.trim().toLowerCase();
  const mine = useMemo(() => inScope(people, scope, classes), [people, scope, classes]);
  const f = useMemo(() => countFigures(mine), [mine]);
  const count = (one: Show) => mine.filter((p) => fits(p, one)).length;
  const named = q ? mine.filter((p) => (p.full_name ?? '').toLowerCase().includes(q)) : mine;
  const levels: [Level, Level] = !s ? ['school', 'section'] : first === 'class' ? ['class', 'section'] : ['section', 'class'];
  const tree = learnerTree(named, show, levels, classes);
  const total = tree.reduce((sum, b) => sum + b.inside.reduce((n, i) => n + i.people.length, 0), 0);
  const open = Boolean(q) || total <= SHORT;
  const empty = s && !q && show === 'here' ? emptySections(mine, s.id, classes) : [];
  const size = (b: Branch) => (show === 'here' ? `${b.f.here} here` : learners(b.f.here + b.f.check));
  const chip = (one: Show) => (
    <button key={one} type="button" aria-pressed={show === one} onClick={() => setShow(one)} className={`flex min-h-11 items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left text-sm font-semibold ${show === one ? 'border-primary bg-primary/15 text-primary' : 'border-border bg-card text-foreground hover:border-primary/50'}`}>
      <span>{SHOWS[one]}</span><span className="tabular-nums">{count(one).toLocaleString()}</span>
    </button>
  );
  return (
    <div className="space-y-4">
      <button type="button" onClick={back} className={LINK}>Back to every school</button>
      <section className={`${CARD} space-y-3 p-4 sm:p-5`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="break-words text-xl font-bold text-foreground">{teacher ? `${teacher}’s learners${s ? ` at ${s.name}` : ''}` : s ? s.name : 'Every school'}</h2>
            {s && !teacher && <p className="break-words text-sm text-muted-foreground">{[[s.city, s.state].filter(Boolean).join(', '), s.teachers.length ? `Taught by ${s.teachers.join(', ')}` : 'No teacher yet'].filter(Boolean).join('. ')}</p>}
          </div>
          {s && !teacher && s.score !== null && <p className={`shrink-0 text-right text-3xl font-bold tabular-nums ${TONE[toneOf(s.score)]}`}>{s.score}<span className="block text-xs font-semibold text-muted-foreground">out of 100</span></p>}
        </div>
        <p className="text-base text-foreground">{inPlainWords(f).join(' ')}</p>
        {f.check > 0 && <p className="rounded-xl bg-sky-500/10 p-3 text-sm text-foreground">{f.check === 1 ? '1 child' : `${f.check.toLocaleString()} children`} from last session {f.check === 1 ? 'has' : 'have'} not been checked. They are not in the numbers above.</p>}
        {s && (
          <div className="flex flex-wrap gap-2">
            {s.id && <Link href={termsLink} className={BTN}>Other years and terms</Link>}
            {s.classes > 0 && <Link href={`/dashboard/classes?school=${encodeURIComponent(s.name)}`} className={BTN}>Classes page</Link>}
            {s.left > 0 && !teacher && <Link href={`/dashboard/records?${new URLSearchParams({ type: 'Student', family: 'gone', school: s.id ? s.name : 'none' })}`} className={BTN}>See the {s.left} who left</Link>}
            {s.here > 0 && s.id && !teacher && <button type="button" disabled={busy} onClick={moveUp} className={BTN}>{busy ? 'Looking…' : 'Move classes up'}</button>}
          </div>
        )}
      </section>

      <div role="group" aria-label="Whose names to show" className="space-y-2">
        <p className="text-sm font-bold text-foreground">This term. Press one to see the names.</p>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-5">{NOW.map(chip)}</div>
        {f.check > 0 && <><p className="pt-1 text-sm font-bold text-foreground">Last session</p><div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-5">{chip('check')}</div></>}
      </div>

      <div className={`grid grid-cols-1 gap-2 ${s ? 'sm:grid-cols-[auto_minmax(0,1fr)]' : ''}`}>
        {s && (
          <div role="group" aria-label="Open the school by" className="grid grid-cols-2 gap-1.5">
            {([['section', 'By section'], ['class', 'By class']] as const).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={first === id} onClick={() => setFirst(id)} className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${first === id ? 'bg-primary/15 text-primary ring-1 ring-primary/40' : 'bg-muted/50 text-foreground hover:bg-muted'}`}>{label}</button>
            ))}
          </div>
        )}
        <input value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a learner" placeholder="Find a learner in this list" className={FIELD} />
      </div>

      <h3 className="text-lg font-bold text-foreground">{SHOWS[show]}: {total.toLocaleString()}</h3>
      {tree.length === 0 && <p className={`${CARD} p-4 text-sm text-foreground`}>{q ? 'Nobody in this list has that name.' : 'Nobody. There is nothing to do here.'}</p>}
      <ul className="space-y-2">
        {tree.map((b) => (
          <li key={`${show}-${levels[0]}-${b.key}-${open}`}>
            <details open={open} className={`${CARD} group/one overflow-hidden`}>
              <summary className="relative grid cursor-pointer list-none grid-cols-1 gap-2 p-4 pr-12 sm:grid-cols-2 sm:items-center [&::-webkit-details-marker]:hidden">
                <span className="min-w-0">
                  <span className="block break-words font-bold text-foreground">{b.label}</span><span className="block text-sm text-muted-foreground">{size(b)}</span>
                  <ChevronDownIcon aria-hidden className="absolute right-4 top-5 h-5 w-5 text-muted-foreground transition-transform group-open/one:rotate-180" />
                </span>
                {show === 'here' && <ResultBar f={b.f} />}
              </summary>
              <div className="space-y-2 border-t border-border bg-muted/30 p-2 sm:p-3">
                <SectionLinks b={b} show={show} />
                {b.inside.map((i) => (
                  <details key={i.key} open={open || b.inside.length === 1} className="group/two overflow-hidden rounded-xl border border-border bg-card">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
                      <span className="min-w-0"><b className="break-words text-foreground">{i.label}</b> <span className="text-muted-foreground">{size(i)}</span></span>
                      <ChevronDownIcon aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open/two:rotate-180" />
                    </summary>
                    <div className="border-t border-border"><SectionLinks b={i} show={show} /><ul className="divide-y divide-border">{i.people.map((p) => <Learner key={p.id} p={p} />)}</ul></div>
                  </details>
                ))}
              </div>
            </details>
          </li>
        ))}
      </ul>
      {empty.length > 0 && <p className="text-sm text-muted-foreground">Open sections with nobody in them: {empty.map((c) => c.name).join('; ')}.</p>}
    </div>
  );
}
