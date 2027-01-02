'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { between, sessionTotals, taughtBy, teacherBefore, termTotals, trust, type ClassLearner, type ClassStory, type ClassTerm, type TermName } from '@/lib/accountability/class-story';
import type { Group, Person } from '@/lib/accountability/types';
import { ArrowPathIcon, ChevronDownIcon } from '@/lib/icons';
import LearnerStory from './LearnerStory';
import { BTN, CARD, FIELD, ResultBar, Section, SplitBar, TONE, learners } from './look';

type Payload = { terms: TermName[]; classes: ClassStory[] };
export type TermAddress = { term?: string; school?: string; teacher?: string };
type Want = 'all' | 'weeks' | 'unsure' | 'changed' | 'waiting' | 'none' | 'gone';
type Row = { c: ClassStory; t: ClassTerm; before: ReturnType<typeof teacherBefore> };

const WANTS: Record<Want, { label: string; test: (r: Row) => boolean }> = {
  all: { label: 'Every class', test: () => true },
  unsure: { label: 'Has names nobody checked', test: (r) => r.t.unsure > 0 },
  changed: { label: 'Teacher changed', test: (r) => r.before !== null },
  waiting: { label: 'Results not published', test: (r) => r.t.waiting > 0 },
  none: { label: 'Someone has no result', test: (r) => r.t.sure > r.t.published + r.t.waiting },
  weeks: { label: 'Past weeks not ticked', test: (r) => (r.t.weeks?.open ?? 0) > 0 },
  gone: { label: 'Someone left or moved', test: (r) => r.t.left + r.t.moved > 0 },
};
const ORDERS = {
  school: { label: 'By school', by: () => 0 },
  size: { label: 'Most learners first', by: (a: Row, b: Row) => b.t.sure + b.t.unsure - a.t.sure - a.t.unsure },
  unsure: { label: 'Most not checked first', by: (a: Row, b: Row) => b.t.unsure - a.t.unsure },
  gone: { label: 'Most left or moved first', by: (a: Row, b: Row) => b.t.left + b.t.moved - a.t.left - a.t.moved },
} as const;
const CHIP = { good: 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300', warn: 'bg-amber-500/10 text-amber-900 dark:text-amber-200', bad: 'bg-rose-500/10 text-rose-700 dark:text-rose-300', plain: 'bg-muted text-foreground' } as const;
const STATES: Record<ClassLearner['state'], { label: string; tone: keyof typeof TONE }> = {
  sure: { label: 'On the list, and shown to be there', tone: 'good' }, unsure: { label: 'Only a name, nobody checked', tone: 'bad' }, moved: { label: 'Moved to another class', tone: 'plain' }, left: { label: 'Taken off, or left', tone: 'plain' },
};
const day = (at: string) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' });
const sessionLine = (terms: ReadonlyArray<{ id: string; classes: ClassStory[] }>) => {
  const sum = sessionTotals([...new Map(terms.flatMap((t) => t.classes.map((c) => [c.id, c] as const))).values()], terms.map((t) => t.id));
  return `${sum.published.toLocaleString()} result${sum.published === 1 ? '' : 's'} published. ${sum.total ? `${sum.taught} of ${sum.total} weeks ticked as taught.` : 'No scheme of work was kept here.'}`;
};
const weeksLine = (t: ClassTerm) => (t.weeks ? `Scheme: ${t.weeks.taught} of ${t.weeks.total} weeks ticked as taught` : 'Scheme: no topics were published');
const bar = (t: ClassTerm) => ({ here: t.sure, published: t.published, waiting: t.waiting, none: t.sure - t.published - t.waiting });

function Trust({ t }: { t: ClassTerm }) {
  const { word, tone } = trust(t);
  return <span className={`inline-block rounded-lg px-2 py-1 text-xs font-semibold ${CHIP[tone]}`}>{word}</span>;
}

/** Who put the names there. When no person did, that is said. */
const putBy = (t: ClassTerm) => {
  const rest = t.sure - t.by.reduce((sum, b) => sum + b.n, 0);
  return [...t.by.map((b) => `${b.name} put ${b.n}, ${day(b.from) === day(b.to) ? day(b.to) : `${day(b.from)} to ${day(b.to)}`}`), ...(rest > 0 ? [`${rest} ${t.by.length ? 'more ' : ''}with no name saved, known from a result, a lesson or the system`] : [])];
};

function Name({ l, person, school }: { l: ClassLearner; person?: Person; school: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted/50">
        <span className="min-w-0"><span className="block break-words font-medium text-foreground">{l.name}</span><span className="block break-words text-xs text-muted-foreground">{l.how.charAt(0).toUpperCase() + l.how.slice(1)}</span></span>
        <ChevronDownIcon aria-hidden className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <LearnerStory p={{ id: l.id, full_name: l.name, school_name: person?.school_name ?? school, group: person?.group ?? ('left' as Group) }} />}
    </li>
  );
}

/** One class: every term it has had, side by side, then the names of the chosen term. */
function ClassHistory({ c, t, people }: { c: ClassStory; t: ClassTerm; people: ReadonlyMap<string, Person> }) {
  return (
    <div className="space-y-4 border-t border-border bg-muted/30 p-3 sm:p-4">
      <section aria-label="Every term of this class">
        <h4 className="text-sm font-bold text-foreground">This class, term by term</h4>
        <ol className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-3">
          {[...c.terms].reverse().map((one) => {
            const was = teacherBefore(c, one.id);
            return (
              <li key={one.id} className={`space-y-1 rounded-xl border bg-card p-3 text-sm ${one.id === t.id ? 'border-primary' : 'border-border'}`}>
                <p className="font-bold text-foreground">{one.label}{one.current ? ', now' : ''}</p>
                <p className="text-foreground">{taughtBy(c, one) ? <>Taught by <b>{taughtBy(c, one)}</b></> : 'No teacher saved'}{was && <span className={`block font-semibold ${TONE.warn}`}>Changed. It was {was.name}.</span>}</p>
                <p className="text-foreground">{learners(one.sure + one.unsure)}{one.left ? `, ${one.left} left` : ''}{one.moved ? `, ${one.moved} moved class` : ''}</p>
                <p className={one.weeks?.open ? `font-semibold ${TONE.warn}` : 'text-muted-foreground'}>{weeksLine(one)}</p>
                <Trust t={one} />
              </li>
            );
          })}
        </ol>
        {c.changes.length > 0 && <ul className="mt-2 text-sm text-foreground">{c.changes.map((one) => <li key={one.at}>{day(one.at)}: given to {one.to ?? 'nobody'}{one.from ? `, taken from ${one.from}` : ''}{one.by ? `, by ${one.by}` : ''}.</li>)}</ul>}
        <p className="mt-2 text-sm text-muted-foreground">{c.made.at ? `Class made on ${day(c.made.at)}${c.made.by ? ` by ${c.made.by}` : ''}. ` : ''}{c.open ? '' : 'This class is closed. '}<Link href={`/dashboard/classes/${c.id}${t.current && t.unsure ? '?operation=roster' : ''}`} className="inline-flex min-h-11 items-center font-semibold text-primary hover:underline">{t.current && t.unsure ? 'Say who is still here' : 'Open the class'}</Link></p>
      </section>
      <section aria-label="Names">
        <h4 className="text-sm font-bold text-foreground">Names in {t.label}</h4>
        <p className="text-sm text-muted-foreground">{putBy(t).join('. ')}{putBy(t).length ? '.' : ''}{t.teachers.length ? ` Results written by ${t.teachers.map((x) => `${x.name} (${x.n})`).join(', ')}.` : ''}</p>
        <div className="mt-2 space-y-2">
          {(Object.keys(STATES) as Array<ClassLearner['state']>).map((state) => {
            const list = t.learners.filter((l) => l.state === state);
            return list.length > 0 && (
              <details key={state} open={list.length <= 30} className="group/names overflow-hidden rounded-xl border border-border bg-card">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-sm font-semibold [&::-webkit-details-marker]:hidden"><span className={TONE[STATES[state].tone]}>{STATES[state].label}: {list.length}</span><ChevronDownIcon aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open/names:rotate-180" /></summary>
                <ul className="divide-y divide-border border-t border-border">{list.map((l) => <Name key={l.id} l={l} person={people.get(l.id)} school={c.school} />)}</ul>
              </details>
            );
          })}
          {t.learners.length === 0 && <p className="text-sm text-foreground">No names were saved for this term.</p>}
        </div>
      </section>
    </div>
  );
}

function ClassRow({ row: { c, t, before }, people }: { row: Row; people: ReadonlyMap<string, Person> }) {
  const [open, setOpen] = useState(false);
  const first = t.by[0], rest = t.by.length - 1;
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="relative grid w-full grid-cols-1 gap-x-6 gap-y-2 p-4 pr-12 text-left hover:bg-muted/40 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.2fr)]">
        <span className="min-w-0">
          <span className="block break-words font-semibold text-foreground">{c.name}{c.open ? '' : ' (closed)'}</span>
          <span className="block text-sm text-foreground">{taughtBy(c, t) ?? 'No teacher saved'}{before && <span className={`font-semibold ${TONE.warn}`}>, was {before.name}</span>}</span>
        </span>
        <span className="min-w-0 space-y-1">
          <span className="flex flex-wrap items-center gap-2"><b className="text-sm tabular-nums text-foreground">{learners(t.sure + t.unsure)}</b><Trust t={t} /></span>
          <span className="block text-xs text-muted-foreground">{first ? `Put there by ${first.name}${rest > 0 ? ` and ${rest} more` : ''}, ${day(first.to)}` : t.sure ? 'No name saved for who put them there' : t.unsure ? 'Names carried over from before' : ''}{t.left + t.moved > 0 && `${first || t.sure || t.unsure ? '. ' : ''}${[t.left && `${t.left} left`, t.moved && `${t.moved} moved class`].filter(Boolean).join(', ')}`}</span>
        </span>
        <span className="min-w-0">{t.sure > 0 ? <ResultBar f={bar(t)} /> : <span className="text-sm text-muted-foreground">No results to show</span>}<span className="mt-1 block text-xs text-muted-foreground">{weeksLine(t)}</span></span>
        <ChevronDownIcon aria-hidden className={`absolute right-4 top-5 h-5 w-5 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <ClassHistory c={c} t={t} people={people} />}
    </li>
  );
}

/** Any year, any term: which classes ran, whether their lists can be trusted, who made them, who taught, and where the children went. */
export default function TermExplorer({ at, go, people }: { at: TermAddress; go: (to: TermAddress) => void; people: Person[] }) {
  const [data, setData] = useState<Payload | null>(null);
  const [problem, setProblem] = useState('');
  const [want, setWant] = useState<Want>('all');
  const [order, setOrder] = useState<keyof typeof ORDERS>('school');
  const [find, setFind] = useState('');
  const load = useCallback(async () => {
    setProblem('');
    try {
      const res = await fetch('/api/admin/accountability/classes', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setData(json);
    } catch (cause) { setProblem((cause instanceof Error && cause.message) || 'The terms could not be read. Please try again.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const person = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const all = useMemo(() => data?.classes ?? [], [data]);
  const schools = useMemo(() => [...new Map(all.map((c) => [c.school_id ?? 'none', c.school ?? 'No school'])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [all]);
  const teachers = useMemo(() => {
    const names = new Map<string, string>();
    for (const c of all) if (c.teacher_id && c.teacher) names.set(c.teacher_id, c.teacher);
    return [...names].sort((a, b) => a[1].localeCompare(b[1]));
  }, [all]);
  // A teacher is found by who wrote the results in a term, as well as by who has the class now.
  const teacherName = at.teacher ? teachers.find(([id]) => id === at.teacher)?.[1] : undefined;
  const inSchool = useMemo(() => all.filter((c) => !at.school || (c.school_id ?? 'none') === at.school), [all, at.school]);
  const terms = useMemo(() => {
    const theirs = (c: ClassStory, id: string) => { const t = c.terms.find((x) => x.id === id); return !teacherName || taughtBy(c, t) === teacherName || !!t?.teachers.some((x) => x.name === teacherName); };
    return (data?.terms ?? []).map((t) => { const classes = inSchool.filter((c) => theirs(c, t.id)); return { ...t, classes, sum: termTotals(classes, t.id) }; }).filter((t) => t.current || t.sum.sure + t.sum.unsure > 0);
  }, [data, inSchool, teacherName]);

  if (problem) return <p role="alert" className={`${CARD} p-4 text-sm text-foreground`}>{problem} <button type="button" onClick={() => void load()} className="min-h-11 font-semibold text-primary">Try again</button></p>;
  if (!data) return <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground"><ArrowPathIcon className="h-5 w-5 animate-spin text-primary" /> Reading every term…</p>;

  const chosen = terms.find((t) => t.id === at.term) ?? terms.find((t) => t.current) ?? terms[0];
  const years = [...new Set(terms.map((t) => t.year))], most = Math.max(1, ...terms.map((t) => t.sum.sure + t.sum.unsure));
  const before = chosen && terms[terms.indexOf(chosen) + 1], next = chosen && before ? between(inSchool, before.id, chosen.id) : null;
  const q = find.trim().toLowerCase();
  const rows = (chosen?.classes ?? []).flatMap((c): Row[] => { const t = c.terms.find((x) => x.id === chosen!.id); return t && t.learners.length + t.teachers.length > 0 || (t?.current && c.open) ? [{ c, t: t!, before: teacherBefore(c, chosen!.id) }] : []; });
  const list = rows.filter((r) => WANTS[want].test(r) && (!q || `${r.c.name} ${r.c.school ?? ''} ${r.c.teacher ?? ''} ${r.t.learners.map((l) => l.name).join(' ')}`.toLowerCase().includes(q))).sort(ORDERS[order].by);
  const groups = order === 'school' ? schools.map(([id, name]) => ({ id, name, rows: list.filter((r) => (r.c.school_id ?? 'none') === id) })).filter((g) => g.rows.length) : [{ id: 'all', name: '', rows: list }];

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <select aria-label="School" value={at.school ?? ''} onChange={(e) => go({ ...at, school: e.target.value || undefined })} className={FIELD}><option value="">Every school</option>{schools.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
        <select aria-label="Teacher" value={at.teacher ?? ''} onChange={(e) => go({ ...at, teacher: e.target.value || undefined })} className={FIELD}><option value="">Every teacher</option>{teachers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      </div>

      <Section title="Choose a term" about="Green names are true: a person put them on the list, or they have a result or came to a lesson. Red names were only carried over.">
        <div className="space-y-4">
          {years.map((year) => (
            <div key={year}>
              <h3 className="text-sm font-bold text-foreground">{year} session</h3>
              <p className="mb-1.5 text-xs text-muted-foreground">{sessionLine(terms.filter((t) => t.year === year))}</p>
              <ul className={`${CARD} divide-y divide-border overflow-hidden`}>
                {terms.filter((t) => t.year === year).map((t) => (
                  <li key={t.id}>
                    <button type="button" aria-pressed={t.id === chosen?.id} onClick={() => go({ ...at, term: t.id })} className={`grid w-full grid-cols-1 gap-2 p-4 text-left sm:grid-cols-[10rem_minmax(0,1fr)] sm:items-center sm:gap-4 ${t.id === chosen?.id ? 'bg-primary/10 ring-2 ring-inset ring-primary' : 'hover:bg-muted/40'}`}>
                      <span><span className="block font-bold text-foreground">{t.term}</span><span className="block text-xs text-muted-foreground">{t.current ? 'Now. ' : ''}{t.sum.classes} class{t.sum.classes === 1 ? '' : 'es'}</span></span>
                      <span className="min-w-0">
                        <span aria-hidden className="flex h-4 gap-0.5" style={{ width: `${Math.max(2, ((t.sum.sure + t.sum.unsure) / most) * 100)}%` }}>
                          {t.sum.sure > 0 && <span className="rounded-sm bg-emerald-600" style={{ flexGrow: t.sum.sure }} />}{t.sum.unsure > 0 && <span className="rounded-sm bg-rose-500" style={{ flexGrow: t.sum.unsure }} />}
                        </span>
                        <span className="mt-1 block text-sm text-foreground"><b className="tabular-nums">{t.sum.sure.toLocaleString()}</b> true, <b className="tabular-nums">{t.sum.unsure.toLocaleString()}</b> not checked</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      {chosen && before && next && next.from > 0 && (
        <Section title={`From ${before.term} to ${chosen.term}`} about={`What became of the ${next.from.toLocaleString()} learners on the ${before.term} ${before.year} lists.`}>
          <div className={`${CARD} p-4`}>
            <SplitBar of={next.from} parts={[{ says: 'Came on, on a true list', n: next.stayed, fill: 'bg-emerald-600' }, { says: 'Name carried over, nobody checked', n: next.unsure, fill: 'bg-rose-500' }, { says: 'Not on a list any more', n: next.gone, fill: 'bg-sky-600' }]} />
            <p className="mt-3 text-sm text-foreground">{next.fresh.toLocaleString()} on the {chosen.term} lists {next.fresh === 1 ? 'was' : 'were'} not on a {before.term} list.{!before.current && ' Older lists were filled in from results, so a child with no result then may be missing from them.'}</p>
          </div>
        </Section>
      )}

      {chosen && (
        <Section title={`Classes in ${chosen.term} ${chosen.year}`} about="Press a class to see its other terms, its teachers and its names.">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a class or learner" placeholder="Class, teacher or learner" className={FIELD} />
            <select aria-label="Which classes" value={want} onChange={(e) => setWant(e.target.value as Want)} className={FIELD}>{(Object.keys(WANTS) as Want[]).map((key) => <option key={key} value={key}>{WANTS[key].label} ({rows.filter(WANTS[key].test).length})</option>)}</select>
            <select aria-label="Order of classes" value={order} onChange={(e) => setOrder(e.target.value as keyof typeof ORDERS)} className={FIELD}>{(Object.keys(ORDERS) as Array<keyof typeof ORDERS>).map((key) => <option key={key} value={key}>{ORDERS[key].label}</option>)}</select>
          </div>
          {list.length === 0 && <div className={`${CARD} space-y-3 p-4 text-sm text-foreground`}><p>No class matches.</p>{(q || want !== 'all') && <button type="button" onClick={() => { setFind(''); setWant('all'); }} className={BTN}>Show every class</button>}</div>}
          {groups.map((g) => g.rows.length > 0 && (
            <div key={g.id}>
              {g.name && <h3 className="mb-1.5 break-words text-sm font-bold text-foreground">{g.name}</h3>}
              <ul className={`${CARD} divide-y divide-border overflow-hidden`}>{g.rows.map((row) => <ClassRow key={`${chosen.id}-${row.c.id}`} row={row} people={person} />)}</ul>
            </div>
          ))}
        </Section>
      )}
    </div>
  );
}
