'use client';

import { LessonGuide } from '@/components/curriculum/LessonGuide';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { PracticeSheet } from '@/components/curriculum/PracticeSheet';
import { SchemeDatesForm } from '@/components/curriculum/SchemeDatesForm';
import {
  byNeed, NEEDS_ATTENTION, shortDay, schemeCoverage, schemeHtml, schemeMessage, schemeRows, schemeSummary, WEEK_KIND_LABELS, weeksToConfirm,
  type CarriedTopic, type CoverageRow, type HeldLesson, type NextTermGap, type SchemeDate, type SchemeWeek, type TermScheme,
} from '@/lib/academic/term-scheme';
import { buildClassTeachingHref, buildCurriculumHref, buildReleaseHref, buildSchemeHref } from '@/lib/curriculum/href';
import { stepsInWeeks, teamKindFor } from '@/lib/teams/teams';
import { teamsHref } from '@/components/teams/ClassTeams';
import { printHtml } from '@/lib/print/print-document';
import { ActivityBook } from '@/components/curriculum/ActivityBook';

/** Present only for an administrator or the class's own teacher. */
export interface SchemeStaff {
  office: boolean;
  start: string | null;
  /** Different lessons in one week: one, except for an intensive course. */
  sessions: number;
  /** How often the class meets in a week, from the timetable. */
  periods?: number;
  /** Every lesson recorded as held, and the register it came from. */
  held: HeldLesson[];
  termStart: string | null;
  termEnd: string | null;
  hasNextTerm: boolean;
  lastTerm?: string | null;
  courseId?: string | null;
  programId?: string | null;
  notes: string[];
}
export type Scheme = TermScheme & { learners: string[]; learnerIds?: string[]; staff?: SchemeStaff };

/** Every change goes to the class plan itself, through the same doors the class pages use. */
async function send(url: string, method: string, body: unknown): Promise<string | null> {
  try {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return json.error || 'That could not be saved. Please try again.';
    return json.data?.failed_count ? json.warning || 'That could not be saved. Please try again.' : null;
  } catch {
    return 'Check your internet and try again.';
  }
}
export const savePlan = (planId: string, body: unknown) => send(`/api/lesson-plans/${planId}`, 'PATCH', body);
export const saveTaught = (classId: string, planId: string, weeks: number[], sessions: number, taught: boolean) =>
  send(`/api/classes/${classId}/teaching-workspace`, 'POST', {
    action: 'record_delivery_bulk', lesson_plan_id: planId, status: taught ? 'delivered' : 'planned',
    targets: weeks.flatMap((week) => Array.from({ length: sessions }, (_, i) => ({ week_number: week, session: i + 1 }))),
  });
/** One lesson of one week, tied to the register it was held in. */
export const savePart = (classId: string, part: { planId: string; week: number; session: number; taught: boolean; classSessionId: string | null }) =>
  send(`/api/classes/${classId}/teaching-workspace`, 'POST', {
    action: 'record_delivery', lesson_plan_id: part.planId, week_number: part.week, session: part.session,
    status: part.taught ? 'delivered' : 'planned', class_session_id: part.classSessionId,
  });
interface Payload {
  schools: Array<{ id: string; name: string }>;
  schoolId: string | null;
  terms: Array<{ key: string; label: string }>;
  term: string | null;
  schemes: Scheme[];
  wholeSchool: boolean;
  office?: boolean;
  /** Every class in every school; only for an administrator who has not chosen a school. */
  overview?: { termLabel: string; rows: CoverageRow[]; nextTerm?: { label: string; starts: string; gaps: NextTermGap[] } | null } | null;
}

const BUTTON = 'inline-flex min-h-11 touch-manipulation items-center justify-center rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted';
const FIELD = 'min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground sm:text-sm';

function useTermScheme(schoolId: string, term: string) {
  const [data, setData] = useState<Payload | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let current = true;
    void (async () => {
      setLoading(true);
      setProblem(null);
      try {
        const res = await fetch(`/api/curricula/term-scheme?${new URLSearchParams({ school_id: schoolId, term })}`, { cache: 'no-store' });
        const json = await res.json().catch(() => ({}));
        if (!current) return;
        if (res.ok && json.data) setData(json.data);
        else setProblem(json.error || 'The scheme of work could not be loaded.');
      } catch {
        if (current) setProblem('Check your internet and try again.');
      } finally {
        if (current) setLoading(false);
      }
    })();
    return () => { current = false; };
  }, [schoolId, term, again]);
  return { data, problem, loading, retry: useCallback(() => setAgain((n) => n + 1), []) };
}

function where(scheme: TermScheme): string {
  if (scheme.state === 'running') return `Now in week ${scheme.currentWeek}`;
  if (scheme.state === 'not_started') return 'Starts soon';
  if (scheme.state === 'finished') return `All ${scheme.weeks.length} weeks have passed`;
  return '';
}

const MAIN = 'inline-flex min-h-12 touch-manipulation items-center justify-center rounded-xl bg-primary px-5 text-center text-[15px] font-semibold text-primary-foreground hover:opacity-90';
const LINK = 'inline-flex min-h-11 items-center rounded-lg pr-4 text-sm font-semibold text-primary disabled:opacity-50';

function SchoolDate({ date }: { date: SchemeDate }) {
  return (
    <li className="border-l-4 border-l-amber-500 bg-amber-500/10 p-4 sm:px-6">
      <h3 className="font-bold leading-snug">{date.label}</h3>
      <p className="text-sm">{date.when}</p>
      {date.covers.length > 0 && <p className="mt-1 break-words text-sm leading-6 text-muted-foreground">Covers: {date.covers.join('; ')}</p>}
    </li>
  );
}

function Week({ week, now, team, staff, scheme, busy, onTaught, onCarry, onSheet }: {
  week: SchemeWeek; now: boolean; team: string[]; staff?: SchemeStaff; scheme: Scheme; busy: boolean;
  onTaught: (taught: boolean) => void; onCarry: (carry: boolean) => void; onSheet: () => void;
}) {
  return (
    <li className={`flex gap-3 p-4 sm:gap-5 sm:px-6 ${now ? 'bg-primary/10' : ''}`} aria-current={now ? 'date' : undefined}>
      <div className="w-14 shrink-0 text-center">
        <p className="text-xs text-muted-foreground">Week</p>
        <p className="text-2xl font-bold leading-none tabular-nums">{week.week}</p>
        {week.starts && <p className="mt-1 text-xs text-muted-foreground">{week.starts}</p>}
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="break-words font-bold leading-snug">{week.topic}</h3>
        <p className="mt-1 flex flex-wrap gap-1.5 text-xs font-semibold empty:hidden">
          {now && <span className="rounded-full bg-primary px-2 py-0.5 text-primary-foreground">This week</span>}
          {week.kind !== 'lesson' && <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-amber-950 dark:text-amber-100">{WEEK_KIND_LABELS[week.kind]}</span>}
          {week.carried && <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-sky-950 dark:text-sky-100">Moves to next term</span>}
          {week.taught && <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-emerald-900 dark:text-emerald-200">Taught</span>}
        </p>
        {week.points.length > 0 && (
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-muted-foreground">
            {week.points.map((point) => <li key={point} className="break-words">{point}</li>)}
          </ul>
        )}
        {week.goals.length > 0 && (
          <details className="mt-1 text-sm">
            <summary className="flex min-h-10 cursor-pointer items-center font-semibold text-primary">What learners should be able to do</summary>
            <ul className="list-disc space-y-1 pb-2 pl-5 leading-6 text-muted-foreground">
              {week.goals.map((goal) => <li key={goal} className="break-words">{goal}</li>)}
            </ul>
          </details>
        )}
        {team.length > 0 && <p className="mt-2 text-sm"><span className="font-semibold">Team project:</span> {team.join(', ')}</p>}
        {staff && !week.carried && <LessonGuide week={week} scheme={scheme} open={now} />}
        <div className="mt-1 flex flex-wrap empty:hidden">
          {(now || week.taught) && week.kind === 'lesson' && <button type="button" onClick={onSheet} className={LINK}>Practice sheet</button>}
          {staff && (<>
            {!week.carried && <button type="button" disabled={busy} onClick={() => onTaught(!week.taught)} className={LINK}>{week.taught ? 'Not taught yet' : 'Mark as taught'}</button>}
            {!week.taught && (staff.hasNextTerm || week.carried) && (
              <button type="button" disabled={busy} onClick={() => onCarry(!week.carried)} className={LINK}>{week.carried ? 'Keep in this term' : 'Move to next term'}</button>
            )}
          </>)}
        </div>
      </div>
    </li>
  );
}

/** Which classes will miss something, most urgent first. A tap opens the class. */
function CoverageList({ rows, title, chosen, showSchool, waiting, onOpen }: {
  rows: CoverageRow[]; title: string; chosen?: string; showSchool: boolean; waiting: boolean; onOpen: (row: CoverageRow) => void;
}) {
  const [all, setAll] = useState(false);
  const need = rows.filter((row) => NEEDS_ATTENTION.includes(row.coverage.level));
  const shown = all ? rows : need.slice(0, 8);
  return (
    <section aria-busy={waiting} className={`overflow-hidden rounded-2xl border border-border bg-card ${waiting ? 'pointer-events-none opacity-60' : ''}`}>
      <div className="p-4 sm:px-6">
        <h2 className="font-bold">{title}</h2>
        <p className="text-sm text-muted-foreground">{need.length ? `${need.length} of ${rows.length} classes need attention.` : `All ${rows.length} classes are on track.`}</p>
      </div>
      {shown.length > 0 && (
        <ul className="divide-y divide-border border-t border-border">
          {shown.map((row) => (
            <li key={row.id ?? row.classId}>
              <button type="button" onClick={() => onOpen(row)} aria-current={row.id === chosen ? 'true' : undefined}
                className={`grid min-h-14 w-full gap-x-6 px-4 py-2.5 text-left text-sm hover:bg-muted sm:grid-cols-2 sm:items-center sm:px-6 ${row.id === chosen ? 'bg-primary/10' : ''}`}>
                <span className="min-w-0">
                  <span className="block break-words font-semibold">{row.className}</span>
                  {(showSchool || row.teacher) && <span className="block break-words text-xs text-muted-foreground">{[showSchool && row.schoolName, row.teacher].filter(Boolean).join(' · ')}</span>}
                </span>
                <span className={NEEDS_ATTENTION.includes(row.coverage.level) ? 'font-semibold text-amber-800 dark:text-amber-300' : 'text-muted-foreground'}>{row.coverage.words}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {rows.length > shown.length || all ? (
        <button type="button" onClick={() => setAll((on) => !on)} className="flex min-h-11 w-full items-center border-t border-border px-4 text-sm font-semibold text-primary hover:bg-muted sm:px-6">{all ? 'Show fewer' : `Show all ${rows.length}`}</button>
      ) : null}
    </section>
  );
}

/** Classes whose curriculum stops before the next term. Only a person can release the rest. */
function NextTermNotice({ next }: { next: { label: string; starts: string; gaps: NextTermGap[] } }) {
  return (
    <section className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm sm:px-6">
      <h2 className="font-bold">{next.label} starts {shortDay(next.starts)}. Some topics are not with the classes yet</h2>
      <ul className="list-disc space-y-1 pl-5 leading-6">
        {next.gaps.map((gap) => (
          <li key={gap.courseId}>
            <Link href={buildReleaseHref({ courseId: gap.courseId })} className="font-bold text-primary hover:underline">{gap.courseTitle}</Link>: {gap.classes} {gap.classes === 1 ? 'class has' : 'classes have'} {gap.newer ? `topics, but ${gap.newer} on the curriculum page ${gap.newer === 1 ? 'is' : 'are'} newer` : 'no topics at all'}
          </li>
        ))}
      </ul>
      <p className="leading-6">Tap a course to look and release. Classes only get what you release.</p>
    </section>
  );
}

/** What each class learns this term, for every kind of login. */
export function TermSchemeView() {
  // Other pages open this one on a class: ?school=…&term=…&class=…&plan=…
  const params = useSearchParams();
  const [asked] = useState(() => new URLSearchParams(params.toString()));
  const [schoolId, setSchoolId] = useState(asked.get('school') ?? '');
  const [term, setTerm] = useState(asked.get('term') ?? '');
  const [picked, setPicked] = useState(asked.get('plan') ?? '');
  const [cameFrom, setCameFrom] = useState<{ key: string; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // Moving to another term keeps the same class open.
  const [follow, setFollow] = useState(asked.get('class') ?? '');
  const [settingDates, setSettingDates] = useState(false);
  const [book, setBook] = useState(false);
  // Opened from the menu to print a book: straight in for one class, otherwise choose the class first.
  const [wantsBook, setWantsBook] = useState(asked.get('open') === 'book');
  const [sheet, setSheet] = useState<SchemeWeek | null>(null);
  const { data, problem, loading, retry } = useTermScheme(schoolId, term);
  const schemes = data?.schemes ?? [];
  const scheme = schemes.find((item) => item.id === picked) ?? schemes.find((item) => item.classId === follow) ?? schemes.find((item) => item.learnerIds?.includes(asked.get('child') ?? '')) ?? schemes[0];
  const missing = !loading && schemes.length > 0 && !!follow && !schemes.some((item) => item.classId === follow || item.id === picked);
  const shownPlan = scheme?.id ?? '';
  const shownClass = scheme?.classId ?? '';
  // The address always names what is on screen, so Back, refresh and a copied link return to it.
  useEffect(() => {
    if (!data || loading) return;
    const here = buildSchemeHref({ schoolId: data.office ? schoolId : data.schoolId, term, classId: shownClass, planId: shownPlan });
    if (window.location.pathname + window.location.search !== here) window.history.replaceState(window.history.state, '', here);
  }, [data, loading, schoolId, term, shownClass, shownPlan]);
  const bookable = schemes.filter((item) => item.staff && item.weeks.length > 0);
  const showBook = book || (wantsBook && !missing && !!scheme && bookable.includes(scheme) && (!!asked.get('class') || bookable.length === 1));
  const behind = scheme?.staff ? weeksToConfirm(scheme) : [];
  const cover = scheme?.staff ? schemeCoverage(scheme) : null;
  const termOver = cover?.level === 'unfinished' || (cover?.level === 'silent' && scheme?.weeksLeft === 0);
  const mine = schemes.filter((item) => item.staff).map((item): CoverageRow => ({
    id: item.id, classId: item.classId, className: item.className, courseTitle: item.courseTitle, schoolId: data?.schoolId ?? '', schoolName: item.schoolName, teacher: '', coverage: schemeCoverage(item),
  })).sort(byNeed);
  const openClass = (row: CoverageRow) => {
    if (!row.id) { window.location.assign(buildClassTeachingHref({ classId: row.classId })); return; }
    if (row.schoolId) setSchoolId(row.schoolId);
    setPicked(row.id);
    setFollow(row.classId);
    document.getElementById('class-scheme')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  // Teams belong to the term being taught or about to start.
  const teamSteps = scheme && (scheme.state === 'running' || scheme.state === 'not_started') ? stepsInWeeks(teamKindFor(scheme.courseTitle), scheme.weeks) : [];
  const lessonCount = scheme?.weeks.filter((week) => week.kind === 'lesson' && !week.carried).length ?? 0;
  // The step that goes with the next lesson to teach, or the first step still to come.
  const teamNow = scheme ? teamSteps.flatMap((steps, at) => (scheme.weeks[at].taught ? [] : steps.map((step) => step.label)))[0] ?? '' : '';
  const print = (list: Scheme[]) => void printHtml(schemeHtml(list, window.location.origin));

  const change = async (job: Promise<string | null>) => {
    setBusy(true);
    const problem = await job;
    setFailed(problem);
    setBusy(false);
    if (!problem) retry();
  };
  const carry = (week: number, on: boolean) => {
    if (!scheme) return;
    const kept = scheme.weeks.filter((item) => item.carried && item.week !== week).map((item) => item.week);
    void change(savePlan(scheme.id, { plan_data: { carried_weeks: on ? [...kept, week] : kept } }));
  };
  const passOnRest = () => {
    if (!scheme || !cover) return;
    const kept = scheme.weeks.filter((item) => item.carried).map((item) => item.week);
    void change(savePlan(scheme.id, { plan_data: { carried_weeks: [...kept, ...cover.open] } }));
  };
  const finishCarried = (item: CarriedTopic) => {
    if (scheme) void change(saveTaught(scheme.classId, item.planId, [item.week], scheme.staff?.sessions ?? 1, !item.taught));
  };

  const share = async () => {
    if (!scheme) return;
    const message = schemeMessage(scheme);
    if (typeof navigator.share === 'function') {
      try { await navigator.share({ title: 'Scheme of Work', text: message }); return; } catch (error) {
        if ((error as Error).name === 'AbortError') return;
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener');
  };

  return (
    <div className="space-y-4">
      {data && (data.schools.length > 1 || data.terms.length > 1 || schemes.length > 1) && (
        <div className="grid gap-3 sm:grid-cols-3">
          {data.schools.length > 1 && (
            <label className="space-y-1 text-sm font-medium">School
              <select value={data.office ? schoolId : schoolId || data.schoolId || ''} onChange={(e) => { setSchoolId(e.target.value); setTerm(''); setPicked(''); setFollow(''); setCameFrom(null); }} className={FIELD}>
                {(data.office || !data.schoolId) && <option value="">{data.office ? 'All schools' : 'Choose a school'}</option>}
                {data.schools.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
              </select>
            </label>
          )}
          {data.terms.length > 1 && (
            <label className="space-y-1 text-sm font-medium">Term
              <select value={data.term ?? ''} onChange={(e) => { setTerm(e.target.value); setCameFrom(null); setFollow(scheme?.classId ?? ''); setPicked(''); }} className={FIELD}>
                {data.terms.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
              </select>
            </label>
          )}
          {schemes.length > 1 && (
            <label className="space-y-1 text-sm font-medium">Class
              <select value={scheme?.id ?? ''} onChange={(e) => { setPicked(e.target.value); setFollow(schemes.find((item) => item.id === e.target.value)?.classId ?? ''); }} className={FIELD}>
                {schemes.map((item) => (
                  <option key={item.id} value={item.id}>{item.learners.length ? `${item.learners.join(', ')} · ` : ''}{item.className} · {item.courseTitle}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}

      {missing && <p role="status" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">The class you opened has no scheme of work for this term. Showing {scheme?.className} instead.</p>}
      {cameFrom && !loading && (
        <button type="button" className={BUTTON} onClick={() => { setTerm(cameFrom.key); setPicked(''); setFollow(scheme?.classId ?? follow); setCameFrom(null); }}>Back to {cameFrom.label}</button>
      )}
      {wantsBook && !showBook && !loading && !problem && (
        <section className="overflow-hidden rounded-2xl border border-primary/40 bg-card">
          <div className="flex items-start justify-between gap-3 p-4 sm:px-6">
            <h2 className="font-bold">{bookable.length ? 'Which class is the activity book for?' : data?.schools.length && !data.schoolId ? 'Choose a school first, then the class for the activity book' : 'There is no activity book yet, because no topics have been released'}</h2>
            <button type="button" onClick={() => setWantsBook(false)} className="min-h-11 shrink-0 text-sm font-semibold text-primary">Close</button>
          </div>
          {bookable.length > 0 && (
            <ul className="divide-y divide-border border-t border-border">
              {bookable.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => { setPicked(item.id); setFollow(item.classId); setBook(true); }} className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-muted sm:px-6">
                    <span className="min-w-0"><span className="block break-words font-semibold">{item.className}</span><span className="block break-words text-xs text-muted-foreground">{item.courseTitle}</span></span>
                    <span className="shrink-0 font-semibold text-primary">Open book</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {!problem && !(wantsBook && !showBook) && mine.length > 1 && <CoverageList title="Which classes to look at first" rows={mine} chosen={scheme?.id} showSchool={false} waiting={loading} onOpen={openClass} />}

      {problem ? (
        <div role="alert" className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-5 text-sm text-rose-900 dark:text-rose-100">
          <p className="font-semibold">{problem}</p>
          <button type="button" onClick={retry} className={`${BUTTON} mt-3`}>Try again</button>
        </div>
      ) : loading && !data ? (
        <div role="status" aria-label="Loading the scheme of work" className="h-72 animate-pulse rounded-2xl border border-border bg-card" />
      ) : !scheme && data?.overview ? (
        <>
          {(data.overview.nextTerm?.gaps.length ?? 0) > 0 && <NextTermNotice next={data.overview.nextTerm!} />}
          <CoverageList title={`What has been taught, ${data.overview.termLabel}`} rows={data.overview.rows} showSchool waiting={loading} onOpen={openClass} />
        </>
      ) : !scheme ? (
        <div className="rounded-2xl border border-dashed border-border px-5 py-12 text-center">
          <p className="font-semibold">{data?.schools.length && !data.schoolId ? 'Choose a school to see its classes' : 'No scheme of work has been released yet'}</p>
          {!(data?.schools.length && !data.schoolId) && <p className="mt-1 text-sm text-muted-foreground">It shows here as soon as the class plan is published.</p>}
        </div>
      ) : (
        <section id="class-scheme" className="scroll-mt-20 overflow-hidden rounded-2xl border border-border bg-card">
          <div className="flex flex-col gap-4 border-b border-border p-4 sm:flex-row sm:items-start sm:justify-between sm:p-6">
            <div className="min-w-0">
              <h2 className="break-words text-xl font-bold leading-tight">{scheme.courseTitle}</h2>
              <p className="mt-1 break-words text-sm text-muted-foreground">
                {scheme.learners.length ? `${scheme.learners.join(', ')} · ` : ''}{scheme.staff ? <Link href={buildClassTeachingHref({ classId: scheme.classId, courseId: scheme.staff.courseId })} className="font-semibold text-primary hover:underline">{scheme.className}</Link> : scheme.className}<br />{scheme.termLabel}{where(scheme) && ` · ${where(scheme)}`}
              </p>
              <p className="mt-2 text-sm">{schemeSummary(scheme.weeks)}</p>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
              <button type="button" onClick={() => print([scheme])} className={BUTTON}>Print</button>
              <button type="button" onClick={() => void share()} className={BUTTON}>Share</button>
              {schemes.length > 1 && <button type="button" onClick={() => print(schemes)} className={`${BUTTON} col-span-2`}>Print all {schemes.length}</button>}
            </div>
          </div>
          {scheme.staff && (
            <div className="space-y-2 border-b border-border p-4 text-sm sm:px-6">
              {scheme.staff.notes.map((note) => <p key={note} className="leading-6">{note}</p>)}
              <div className="grid gap-3 sm:grid-cols-2">
                {scheme.weeks.length > 0 && (
                  <div className="flex flex-col justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/5 p-4">
                    <div><h3 className="text-base font-bold">Activity book</h3><p className="mt-1 leading-6 text-muted-foreground">Every learner writes in it. {lessonCount === 1 ? 'One lesson is' : `${lessonCount} lessons are`} ready to print.</p></div>
                    <button type="button" onClick={() => setBook(true)} className={MAIN}>Print or send to parents</button>
                  </div>
                )}
                {teamSteps.length > 0 && (
                  <div className="flex flex-col justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/5 p-4">
                    <div><h3 className="text-base font-bold">Project teams</h3><p className="mt-1 leading-6 text-muted-foreground">{teamNow ? <>Teams work on: <strong className="text-foreground">{teamNow}</strong></> : 'Teams build one project, a step after each lesson.'}</p></div>
                    <Link href={teamsHref(scheme.classId)} className={MAIN}>Open the teams</Link>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-x-5">
                <Link href={`/dashboard/lesson-plans/${scheme.id}`} className={LINK}>Change topics</Link>
                {scheme.staff.office && scheme.staff.termStart && <button type="button" aria-expanded={settingDates} onClick={() => setSettingDates((open) => !open)} className={LINK}>Start and test dates</button>}
                {scheme.staff.office && <Link href={buildCurriculumHref({ courseId: scheme.staff.courseId, programId: scheme.staff.programId })} className={LINK}>Main curriculum</Link>}
              </div>
              {settingDates && scheme.staff.office && (
                <SchemeDatesForm key={scheme.id} scheme={scheme} others={schemes.filter((item) => item.id !== scheme.id && item.staff?.termStart)}
                  onClose={() => setSettingDates(false)} onSaved={() => { setSettingDates(false); retry(); }} />
              )}
            </div>
          )}
          {cover && cover.level !== 'done' && cover.level !== 'none' && (
            <div className={`space-y-2 border-b border-border p-4 text-sm sm:px-6 ${NEEDS_ATTENTION.includes(cover.level) ? 'bg-amber-500/10' : 'bg-emerald-500/10'}`}>
              <p className="font-semibold">{cover.words}</p>
              {cover.next && !termOver && <p className="break-words leading-6">Teach next: <strong>{cover.next.topic}</strong> ({cover.next.from ? `from ${cover.next.from}` : `week ${cover.next.week}`})</p>}
              {cover.level === 'tight' && scheme.staff?.hasNextTerm && <p className="leading-6">Join two short topics in one lesson, or move one to next term below.</p>}
              {termOver && !scheme.staff?.hasNextTerm && <p className="leading-6">This was the last term of the session. Go over these topics before starting new ones.</p>}
              {(behind.length > 0 || (termOver && scheme.staff?.hasNextTerm && cover.open.length > 0)) && (
                <div className="flex flex-wrap gap-2">
                  {behind.length > 0 && (
                    <button type="button" disabled={busy || loading} className={`${BUTTON} disabled:opacity-50`}
                      onClick={() => void change(saveTaught(scheme.classId, scheme.id, behind, scheme.staff?.sessions ?? 1, true))}>
                      {busy ? 'Saving…' : behind.length === 1 ? `Week ${behind[0]} was taught` : behind.length === 2 ? 'Both past weeks were taught' : `All ${behind.length} past weeks were taught`}
                    </button>
                  )}
                  {termOver && scheme.staff?.hasNextTerm && cover.open.length > 0 && (
                    <button type="button" disabled={busy || loading} onClick={passOnRest} className={`${BUTTON} disabled:opacity-50`}>
                      Move {cover.open.length === 1 ? 'this topic' : `these ${cover.open.length} topics`} to next term
                    </button>
                  )}
                </div>
              )}
              {scheme.unsettled && scheme.staff?.lastTerm && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  {cover.level !== 'unsettled' && <p className="leading-6">{scheme.unsettled.topics} from {scheme.unsettled.from} still to decide on.</p>}
                  <button type="button" className={BUTTON} onClick={() => { const old = scheme.staff!.lastTerm!; setSchoolId(data?.schoolId ?? ''); setCameFrom({ key: data?.term ?? '', label: scheme.termLabel }); setTerm(old); setPicked(''); setFollow(scheme.classId); }}>Go to {scheme.unsettled.from}</button>
                </div>
              )}
              {(behind.length > 1) && <p className="leading-6 text-muted-foreground">If only some were taught, tick those weeks below first.</p>}
            </div>
          )}
          {failed && <p role="alert" className="border-b border-border bg-rose-500/10 p-4 text-sm font-semibold text-rose-900 dark:text-rose-100 sm:px-6">{failed}</p>}
          {(scheme.carriedIn?.length ?? 0) > 0 && (
            <div className="border-b border-border bg-sky-500/10 p-4 sm:px-6">
              <h3 className="font-bold">First, topics from {scheme.carriedIn![0].from}</h3>
              <ul className="mt-1 space-y-1 text-sm">
                {scheme.carriedIn!.map((item) => (
                  <li key={item.week} className="flex flex-wrap items-center gap-x-4">
                    <span className="break-words">{item.topic}{item.taught ? ' (taught)' : ''}</span>
                    {scheme.staff && <button type="button" disabled={busy} onClick={() => finishCarried(item)} className={LINK}>{item.taught ? 'Not taught yet' : 'Mark as taught'}</button>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <ol className="divide-y divide-border">
            {schemeRows(scheme).map((row) => (row.date
              ? <SchoolDate key={`${row.date.kind}-${row.date.start}`} date={row.date} />
              : <Week key={row.week.week} week={row.week} now={row.week.week === scheme.currentWeek} team={teamSteps[scheme.weeks.indexOf(row.week)]?.map((step) => step.label) ?? []} staff={scheme.staff} scheme={scheme} busy={busy || loading}
                  onTaught={(taught) => void change(saveTaught(scheme.classId, scheme.id, [row.week.week], scheme.staff?.sessions ?? 1, taught))}
                  onCarry={(on) => carry(row.week.week, on)}
                  onSheet={() => setSheet(row.week)} />))}
          </ol>
          {showBook && scheme.staff && <ActivityBook key={scheme.id} scheme={scheme} onClose={() => { setBook(false); setWantsBook(false); }} />}
          {sheet && <PracticeSheet scheme={scheme} week={sheet} planId={scheme.staff ? scheme.id : null} onClose={() => setSheet(null)} />}
        </section>
      )}
    </div>
  );
}

/** One line for the timetable: what is being learned this week. */
export function ThisWeekInScheme({ schoolId = '' }: { schoolId?: string }) {
  const { data } = useTermScheme(schoolId, '');
  const running = (data?.schemes ?? []).filter((scheme) => scheme.state === 'running');
  const need = (data?.overview?.rows ?? (data?.schemes ?? []).filter((scheme) => scheme.staff).map((scheme) => ({ coverage: schemeCoverage(scheme) })))
    .filter((row) => NEEDS_ATTENTION.includes(row.coverage.level)).length;
  const rows = running.slice(0, 6).map((scheme) => ({ scheme, week: scheme.weeks.find((week) => week.week === scheme.currentWeek) })).filter((row) => row.week);
  return (
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-bold">{rows.length ? 'What we are learning this week' : 'What we will learn this term'}</h2>
        <Link href={buildSchemeHref({ schoolId })} className={`${BUTTON} shrink-0`}>See and print</Link>
      </div>
      {need > 0 && <p className="mt-2 text-sm font-semibold text-amber-800 dark:text-amber-300">{need} {need === 1 ? 'class has' : 'classes have'} topics to sort out so that nothing is missed.</p>}
      {rows.length > 0 && (
        <ul className="mt-3 space-y-2 text-sm">
          {rows.map(({ scheme, week }) => (
            <li key={scheme.id}><Link href={buildSchemeHref({ schoolId: schoolId || data?.schoolId, classId: scheme.classId, planId: scheme.id })} className="flex min-h-11 flex-wrap items-center gap-x-1 break-words hover:underline"><span className="font-semibold">{week!.topic}</span> <span className="text-muted-foreground">· {scheme.className}, week {week!.week}</span></Link></li>
          ))}
          {running.length > rows.length && <li className="text-muted-foreground">and {running.length - rows.length} more classes</li>}
        </ul>
      )}
    </section>
  );
}
