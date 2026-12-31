'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ProgressBar } from '@/components/curriculum/ProgressBar';
import { AcademicCapIcon, ArrowLeftIcon, ArrowRightIcon, ChevronDownIcon, DocumentTextIcon, ExclamationTriangleIcon, MagnifyingGlassIcon, PaperAirplaneIcon, UserGroupIcon, XMarkIcon } from '@/lib/icons';
import { searchPeople } from '@/lib/students/smart-name-match';

export const MAIN = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50';
export const QUIET = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50';
export const SOFT = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-primary/40 bg-primary/10 px-4 text-sm font-bold text-primary hover:bg-primary/15 disabled:opacity-50';
/** Green is kept for work that goes out to families. */
export const GREEN = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50';
export const LINK = 'inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline disabled:opacity-50';
export const BOX = 'min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground sm:text-sm';
export const CARD = 'rounded-2xl border border-border bg-card shadow-sm';
export const PILL = 'inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-bold';

export function Initial({ name, big }: { name: string; big?: boolean }) {
  return <span aria-hidden="true" className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${big ? 'bg-primary text-primary-foreground' : 'bg-primary/15 text-primary'}`}>{(name.trim()[0] ?? '?').toUpperCase()}</span>;
}

/** Everything a teacher needs only now and then sits behind one of these. */
/** `note` tells what is inside while it is closed. */
export function Fold({ title, note, children, open }: { title: string; note?: string; children: ReactNode; open?: boolean }) {
  return (
    <details className={`group ${CARD}`} open={open || undefined}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-bold [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 py-2.5">{title}{note && <span className="block break-words font-normal text-muted-foreground">{note}</span>}</span><ChevronDownIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-4 border-t border-border p-4">{children}</div>
    </details>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block min-w-0 space-y-1.5"><span className="block text-sm font-semibold">{label}</span>{children}</label>;
}

/** Something to read once and close. */
export function Notice({ children, bad, onClose, closeLabel }: { children: ReactNode; bad?: boolean; onClose: () => void; closeLabel: string }) {
  return (
    <div role={bad ? 'alert' : 'status'} className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-1 text-sm ${bad ? 'border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200' : 'border-amber-500/30 bg-amber-500/10 text-foreground'}`}>
      <ExclamationTriangleIcon aria-hidden="true" className="h-5 w-5 shrink-0" />
      <p className="min-w-0 flex-1 break-words py-1.5">{children}</p>
      <button type="button" aria-label={closeLabel} onClick={onClose} className="inline-flex h-11 w-11 shrink-0 items-center justify-center"><XMarkIcon className="h-4 w-4" /></button>
    </div>
  );
}

export type TermChoice = { value: string; label: string };
export function TermSelect({ terms, term, onTerm, disabled }: { terms: TermChoice[]; term: string; onTerm: (value: string) => void; disabled?: boolean }) {
  return (
    <select aria-label="Term" value={term} disabled={disabled} onChange={(event) => onTerm(event.target.value)} className={BOX}>
      {terms.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
    </select>
  );
}

/** First screen: one tap on a class starts the work. */
export function ClassPicker({ classes, people, onPerson, terms, term, onTerm, onPick, past, children }: {
  classes: Array<{ id: string; name: string; course: string; school: string; /** Named when the office is looking. */ teacher?: string; learners: number; published: number; drafts: number }>;
  /** Every learner, so a name typed here opens that result at once. */
  people: LearnerRow[];
  onPerson: (id: string) => void;
  terms: TermChoice[];
  term: string;
  onTerm: (value: string) => void;
  onPick: (id: string) => void;
  /** A finished term lists its classes as they were then. */
  past?: ReactNode;
  children?: ReactNode;
}) {
  const [find, setFind] = useState('');
  const [only, setOnly] = useState<'all' | 'write' | 'drafts' | 'done'>('all');
  const words = find.trim();
  const toStart = (row: (typeof classes)[number]) => Math.max(0, row.learners - row.published - row.drafts);
  const fits = { all: () => true, write: (row: (typeof classes)[number]) => toStart(row) > 0, drafts: (row: (typeof classes)[number]) => row.drafts > 0, done: (row: (typeof classes)[number]) => row.learners > 0 && row.published >= row.learners };
  // A class with nobody in it has nothing to write. It is kept out of the way, and a search still finds it.
  const empty = classes.filter((row) => !row.learners);
  const filled = classes.filter((row) => row.learners > 0);
  const usable = words || !filled.length ? classes : filled;
  const shown = searchPeople(usable.filter(words ? fits.all : fits[only]).map((row) => ({ ...row, note: [row.course, row.school, row.teacher].filter(Boolean).join(' ') })), words);
  const severalSchools = new Set(classes.map((row) => row.school)).size > 1;
  const bySchool = new Map<string, typeof shown>();
  for (const row of shown) { const name = severalSchools ? row.school || 'No school' : ''; bySchool.set(name, [...(bySchool.get(name) ?? []), row]); }
  const groups = [...bySchool].sort(([a], [b]) => a.localeCompare(b));
  const found = words.length >= 2 ? searchPeople(people, words).slice(0, 10) : [];
  return (
    <div className="space-y-4">
      <div className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5 ${CARD}`}>
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"><DocumentTextIcon className="h-6 w-6" /></span>
          <div><h1 className="text-xl font-bold">Write Reports</h1><p className="text-sm text-muted-foreground">Tap a class to start.</p></div>
        </div>
        <div className="sm:w-64"><TermSelect terms={terms} term={term} onTerm={onTerm} /></div>
      </div>
      {past}
      {!past && classes.length > 0 && <SearchBox label="Find a class or a learner" value={find} onChange={setFind} />}
      {!past && !words && filled.length > 3 && (
        <FilterTabs label="Which classes to show" value={only} onChange={setOnly} tabs={[['all', 'All', filled.length], ['write', 'To write', filled.filter(fits.write).length], ['drafts', 'With drafts', filled.filter(fits.drafts).length], ['done', 'All published', filled.filter(fits.done).length]]} />
      )}
      {!past && groups.map(([school, rows]) => (
        <section key={school} aria-label={school || 'Classes'} className="space-y-2.5">
          {school && <h2 className="flex flex-wrap items-baseline gap-x-2 pt-1 font-bold">{school}<span className="text-sm font-normal text-muted-foreground">{rows.length} {rows.length === 1 ? 'class' : 'classes'}</span></h2>}
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((row) => (
              <li key={row.id}>
                <button type="button" onClick={() => onPick(row.id)} className={`flex h-full min-h-20 w-full items-center gap-3 p-4 text-left hover:border-primary/50 hover:bg-primary/5 ${CARD}`}>
                  <span aria-hidden="true" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary"><AcademicCapIcon className="h-5 w-5" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-bold">{row.name}</span>
                    <span className="block break-words text-sm text-muted-foreground">{row.course || 'No course yet'}</span>
                    {row.teacher && <span className="block break-words text-sm text-muted-foreground">{row.teacher}</span>}
                    <span className="mt-1.5 flex flex-wrap gap-1.5">
                      <span className={`${PILL} border-primary/25 bg-primary/10 text-primary`}>{row.learners} {row.learners === 1 ? 'learner' : 'learners'}</span>
                      {row.published > 0 && <span className={`${PILL} ${TONE.out}`}>{row.published >= row.learners ? 'All published' : `${row.published} published`}</span>}
                      {row.drafts > 0 && <span className={`${PILL} ${TONE.draft}`}>{row.drafts} {row.drafts === 1 ? 'draft' : 'drafts'}</span>}
                      {toStart(row) > 0 && <span className={`${PILL} ${TONE.none}`}>{toStart(row)} to write</span>}
                    </span>
                  </span>
                  <ArrowRightIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!past && !words && only === 'all' && filled.length > 0 && empty.length > 0 && <p className="text-sm text-muted-foreground">{empty.length} {empty.length === 1 ? 'class has' : 'classes have'} no learners and {empty.length === 1 ? 'is' : 'are'} not shown. Search by name to open one.</p>}
      {!past && found.length > 0 && <><h2 className="pt-1 text-sm font-semibold">Learners</h2><LearnerList rows={found} onOpen={onPerson} /></>}
      {!past && !shown.length && !found.length && <p className={`p-6 text-center text-sm text-muted-foreground ${CARD}`}>{!classes.length ? 'There are no classes this term.' : words ? 'No class or learner has that name.' : 'No class to show here.'}</p>}
      {children}
    </div>
  );
}

export type LearnerRow = { id: string; name: string; note?: string; email?: string; state: 'out' | 'draft' | 'none' };
const STATE = { out: 'Published', draft: 'Draft', none: 'Not started' } as const;
const TONE = {
  out: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200',
  draft: 'border-amber-500/40 bg-amber-500/15 text-amber-900 dark:text-amber-200',
  none: 'border-border bg-muted text-foreground',
} as const;
export function StateTag({ state }: { state: LearnerRow['state'] }) {
  return <span className={`${PILL} ${TONE[state]}`}>{STATE[state]}</span>;
}

function LearnerList({ rows, onOpen }: { rows: LearnerRow[]; onOpen: (id: string) => void }) {
  return (
    <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((row) => (
        <li key={row.id}>
          <button type="button" onClick={() => onOpen(row.id)} className="flex h-full min-h-16 w-full items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5 text-left shadow-sm hover:border-primary/50 hover:bg-primary/5">
            <Initial name={row.name} />
            <span className="min-w-0 flex-1"><span className="block break-words font-bold">{row.name}</span>{row.note && <span className="block break-words text-sm text-muted-foreground">{row.note}</span>}</span>
            <StateTag state={row.state} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** One tap shows only the learners you want. Slides sideways on a small phone. */
export function FilterTabs<T extends string>({ value, onChange, tabs, label: about = 'Which learners to show' }: { label?: string; value: T; onChange: (value: T) => void; tabs: ReadonlyArray<readonly [T, string, number]> }) {
  return (
    <div role="group" aria-label={about} className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1">
      {tabs.map(([id, label, count]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} className={`min-h-10 flex-auto whitespace-nowrap rounded-lg px-2.5 text-xs font-bold sm:text-sm ${value === id ? 'bg-primary text-primary-foreground shadow-sm' : 'text-foreground hover:bg-muted'}`}>{label} {count}</button>
      ))}
    </div>
  );
}

export function SearchBox({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative min-w-0 flex-1">
      <MagnifyingGlassIcon aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input type="search" aria-label={label} placeholder={label} value={value} onChange={(event) => onChange(event.target.value)} className={`${BOX} pl-9`} />
    </div>
  );
}

/** Second screen: the class, how far its results are, and the two ways to work. */
export function ClassBoard({ name, course, classes, classId, onClass, terms, term, onTerm, onBack, rows, others, onOpen, onOpenOther, ask, notices, sheet, whole, onWhole, parentsHref, empty, children }: {
  name: string;
  course: string;
  /** Other classes, so moving to the next one is a single choice. */
  classes: Array<{ id: string; name: string }>;
  classId: string;
  onClass: (id: string) => void;
  terms: TermChoice[];
  term: string;
  onTerm: (value: string) => void;
  onBack: () => void;
  rows: LearnerRow[];
  /** Learners of other classes, offered only when a name is searched. */
  others: LearnerRow[];
  onOpen: (id: string) => void;
  onOpenOther: (id: string) => void;
  /** The one thing the system could not work out by itself. */
  ask?: ReactNode;
  notices?: ReactNode;
  sheet: ReactNode;
  whole: boolean;
  /** Null when there is no class to show as one sheet. */
  onWhole: ((on: boolean) => void) | null;
  parentsHref: string | null;
  empty?: ReactNode;
  children?: ReactNode;
}) {
  const [find, setFind] = useState('');
  const [only, setOnly] = useState<LearnerRow['state'] | 'all'>('all');
  const words = find.trim();
  const shown = searchPeople(rows, words).filter((row) => only === 'all' || row.state === only);
  const out = rows.filter((row) => row.state === 'out').length;
  const drafts = rows.filter((row) => row.state === 'draft').length;
  const next = rows.find((row) => row.state === 'none') ?? rows.find((row) => row.state === 'draft');
  const elsewhere = words.length >= 2 ? searchPeople(others, words).slice(0, 10) : [];
  const left = rows.length - out - drafts;
  const tab = (on: boolean) => `min-h-10 whitespace-nowrap rounded-lg px-2.5 text-sm font-bold sm:px-4 ${on ? 'bg-primary text-primary-foreground shadow-sm' : 'text-foreground hover:bg-muted'}`;
  return (
    <div className="space-y-4">
      <section className={`space-y-4 p-4 sm:p-5 ${CARD}`}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" aria-label="All classes" onClick={onBack} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border text-primary hover:bg-muted"><ArrowLeftIcon className="h-5 w-5" /></button>
            <div className="min-w-0"><h1 className="break-words text-xl font-bold">{name}</h1><p className="break-words text-sm text-muted-foreground">{course}</p></div>
          </div>
          <div className={`grid gap-2 sm:flex sm:shrink-0 ${classes.length > 1 ? 'grid-cols-2' : ''}`}>
            {classes.length > 1 && (
              <select aria-label="Switch class" value={classId} onChange={(event) => onClass(event.target.value)} className={`${BOX} truncate sm:max-w-56`}>
                {!classId && <option value="">Switch class</option>}
                {classes.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
              </select>
            )}
            <div className="min-w-0 sm:w-60"><TermSelect terms={terms} term={term} onTerm={onTerm} /></div>
          </div>
        </div>
        {rows.length > 0 && (
          <div className="flex flex-col gap-3 rounded-xl border border-primary/25 bg-primary/5 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1 space-y-2 sm:max-w-sm">
              <p className="text-sm font-bold">{out === rows.length ? 'Every result is published' : [`${out} of ${rows.length} published`, drafts && `${drafts} ${drafts === 1 ? 'draft' : 'drafts'}`, left && `${left} to start`].filter(Boolean).join(' · ')}</p>
              <ProgressBar percent={(out / rows.length) * 100} label="Results published" />
            </div>
            <div className="flex gap-2">
              {out > 0 && parentsHref && <Link href={parentsHref} className={`${GREEN} min-w-0 flex-1 whitespace-nowrap max-sm:px-2 sm:flex-none`}><PaperAirplaneIcon aria-hidden="true" className="hidden h-4 w-4 sm:block" />Send to parents</Link>}
              {!ask && !whole && next && <button type="button" onClick={() => onOpen(next.id)} className={`${MAIN} min-w-0 flex-1 max-sm:px-2 sm:flex-none`}><span className="truncate">Next: {next.name}</span><ArrowRightIcon aria-hidden="true" className="hidden h-4 w-4 shrink-0 sm:block" /></button>}
            </div>
          </div>
        )}
      </section>
      {notices}
      {ask ? <div className={`p-4 sm:p-5 ${CARD}`}>{ask}</div> : rows.length === 0 ? (
        <div className={`space-y-2 p-6 text-center text-sm ${CARD}`}><p>No learners in this class for this term.</p>{empty}</div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex min-w-0 items-center gap-2 whitespace-nowrap text-base font-bold sm:text-lg"><UserGroupIcon aria-hidden="true" className="hidden h-5 w-5 text-primary sm:block" />Learners ({rows.length})</h2>
            {onWhole && <div role="group" aria-label="How to work" className="flex gap-1 rounded-xl border border-border bg-card p-1">
              <button type="button" aria-pressed={whole} onClick={() => onWhole(true)} className={tab(whole)}>Whole class</button>
              <button type="button" aria-pressed={!whole} onClick={() => onWhole(false)} className={tab(!whole)}>One by one</button>
            </div>}
          </div>
          {whole ? sheet : (
            <div className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row-reverse sm:items-center">
                <FilterTabs value={only} onChange={setOnly} tabs={[['all', 'All', rows.length], ['none', 'Not started', left], ['draft', 'Drafts', drafts], ['out', 'Published', out]]} />
                <SearchBox label="Find a learner" value={find} onChange={setFind} />
              </div>
              {shown.length ? <LearnerList rows={shown} onOpen={onOpen} /> : !elsewhere.length && <p className="p-4 text-center text-sm text-muted-foreground">No learner to show.</p>}
              {elsewhere.length > 0 && <><h2 className="pt-2 text-sm font-semibold">In other classes</h2><LearnerList rows={elsewhere} onOpen={onOpenOther} /></>}
            </div>
          )}
        </>
      )}
      {children}
    </div>
  );
}
