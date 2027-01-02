'use client';

import Link from 'next/link';
import type { ClassFigures, Figures, LearnerRecords, SchoolFigures, TeacherFigures } from '@/lib/accountability/types';
import type { Show } from '@/lib/accountability/school-tree';
import type { Week } from '@/lib/accountability/week';
import TermBreakdown from './TermBreakdown';
import TeachersWaiting from './TeachersWaiting';
import { BTN, CARD, ResultBar, Section, TONE, Tile, learners, toneOf } from './look';

export type TraceLink = (to: { school?: string; teacher?: string; show?: Show }) => string;
export type Todo = { key: string; count: number; title: string; about: string; button: string; href?: string; onClick?: () => void; urgent?: boolean };

const FEW_SCHOOLS = 6;

/** What people really did in the last seven days, from the records they saved. */
function LastDays({ week, teachers }: { week: Week; teachers: TeacherFigures[] }) {
  const came = teachers.filter((t) => t.days !== null && t.days < 7);
  const away = teachers.filter((t) => !came.includes(t));
  const cards = [
    { key: 'came', label: 'Teachers who signed in', value: `${came.length} of ${teachers.length}`, before: away.length ? `Not yet: ${away.map((t) => t.name).join(', ')}` : '', who: came.map((t) => t.name).join(', '), bad: came.length < teachers.length },
    ...week.facts.map((f) => ({
      key: f.key, label: f.label, value: f.now.toLocaleString(), before: `The 7 days before: ${f.before.toLocaleString()}.`,
      who: [...f.who.map((w) => `${w.name} ${w.n}${w.at ? ` (${w.at.map((s) => `${s.name} ${s.n}`).join(', ')})` : ''}`), ...(f.unnamed ? [`${f.unnamed} came in by a form, or no name was saved`] : [])].join(', '), bad: f.key === 'missed' ? f.now > 0 : !f.calm && f.now === 0 && !(week.holiday && f.key === 'registers'),
    })),
  ];
  return (
    <Section title="The last 7 days" about={week.holiday ? 'It is the holiday, so no registers are expected. Results are for this term only.' : 'What people really did, from what they saved. Results are for this term only.'}>
      <ul className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        {cards.map((c) => (
          <li key={c.key} className={`${CARD} p-3 sm:p-4`}>
            <span className={`block text-2xl font-bold tabular-nums ${c.bad ? TONE.bad : TONE.plain}`}>{c.value}</span>
            <span className="block text-sm font-semibold text-foreground">{c.label}</span>
            {c.who && <span className="mt-1 block break-words text-xs text-foreground">{c.who}</span>}
            {c.before && <span className="mt-1 block text-xs text-muted-foreground">{c.before}</span>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export default function OverviewTab({ totals: f, schools, classes, teachers, records, week, todo, peopleLink, traceLink, openSchool, openTeachers }: {
  totals: Figures; schools: SchoolFigures[]; classes: ClassFigures[]; teachers: TeacherFigures[]; records: LearnerRecords | null; week: Week | null; todo: Todo[];
  /** The People page, already set to show these learners. */
  peopleLink: (family: 'current_term' | 'old_term' | 'gone', term?: string, school?: string) => string;
  /** The names behind a number, on this page. */
  traceLink: TraceLink;
  openSchool: (id: string) => void; openTeachers: () => void;
}) {
  const working = schools.filter((s) => s.kind === 'here').sort((a, b) => (a.score ?? 0) - (b.score ?? 0) || b.here - a.here);
  return (
    <>
      <Section title="Results this term" about={f.here ? `${f.published.toLocaleString()} of the ${f.here.toLocaleString()} children here this term have a published result. Press a box to see their names.` : 'Nobody has been marked as here this term.'}>
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <Tile value={f.published.toLocaleString()} label="Published" sub="Families can see it" tone="good" href={traceLink({ show: 'published' })} />
          <Tile value={f.waiting.toLocaleString()} label="Written" sub="Not published yet" tone={f.waiting ? 'warn' : 'plain'} href={traceLink({ show: 'waiting' })} />
          <Tile value={f.none.toLocaleString()} label="Not written" sub="No result yet" tone={f.none ? 'bad' : 'plain'} href={traceLink({ show: 'none' })} />
        </div>
        {f.fresh > 0 && <p className="rounded-xl bg-sky-500/10 p-3 text-sm text-foreground">{learners(f.fresh)} in a school that joined after this term ended. No result is expected from them, so they are not in “Not written”.</p>}
      </Section>

      {(f.check > 0 || f.left > 0) && (
        <Section title="Children from last session" about="They are kept apart. None of them is in any number above or below.">
          <div className="grid grid-cols-2 gap-2 sm:gap-3">
            <Tile value={f.check.toLocaleString()} label="Still here, or left?" sub="Their teacher must say" href={traceLink({ show: 'check' })} />
            <Tile value={f.left.toLocaleString()} label="Left" sub="Old results kept" href={peopleLink('gone')} />
          </div>
        </Section>
      )}

      {week && <LastDays week={week} teachers={teachers} />}

      <TeachersWaiting traceLink={traceLink} teachers={teachers} classes={classes} week={week} openTeachers={openTeachers} />

      <TermBreakdown f={f} schools={schools} records={records} peopleLink={peopleLink} />

      <Section title={todo.length ? `To do (${todo.length})` : 'To do'}>
        {todo.length === 0 ? <p className={`${CARD} p-4 text-sm font-semibold ${TONE.good}`}>Nothing is waiting for you.</p> : (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {todo.map((item) => (
              <li key={item.key} className={`flex flex-col gap-3 rounded-2xl border p-4 shadow-sm ${item.urgent ? 'border-rose-500/40 bg-rose-500/10' : 'border-amber-500/40 bg-amber-500/10'}`}>
                <div className="flex items-start gap-3">
                  <span className={`shrink-0 text-2xl font-bold tabular-nums ${item.urgent ? TONE.bad : TONE.warn}`}>{item.count.toLocaleString()}</span>
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground">{item.title}</p>
                    <p className="text-sm text-foreground/80">{item.about}</p>
                  </div>
                </div>
                {item.href ? <Link href={item.href} className={`${BTN} mt-auto w-full`}>{item.button}</Link> : <button type="button" onClick={item.onClick} className={`${BTN} mt-auto w-full`}>{item.button}</button>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {working.length > 0 && (
        <Section title="Schools that need the most" about={`Lowest score first${working.length > FEW_SCHOOLS ? `. ${FEW_SCHOOLS} of the ${working.length} we are working with` : ''}.`}
          action={<Link href="/dashboard/finance?workspace=paid" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline">Who has paid</Link>}>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {working.slice(0, FEW_SCHOOLS).map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => openSchool(s.id || 'none')} className={`${CARD} flex h-full w-full flex-col gap-2 p-4 text-left hover:border-primary`}>
                  <span className="flex w-full items-start justify-between gap-3">
                    <span className="min-w-0 break-words font-semibold text-foreground">{s.name}</span>
                    <span className={`shrink-0 text-xl font-bold tabular-nums ${TONE[toneOf(s.score ?? 0)]}`}>{s.score}</span>
                  </span>
                  <span className="text-sm text-muted-foreground">{learners(s.here)}, {s.reach} {s.reach === 1 ? 'parent' : 'parents'} we can reach</span>
                  <span className="mt-auto block w-full"><ResultBar f={s} /></span>
                </button>
              </li>
            ))}
          </ul>
          {schools.length > FEW_SCHOOLS && <button type="button" onClick={() => openSchool('')} className={BTN}>See every school</button>}
        </Section>
      )}
    </>
  );
}
