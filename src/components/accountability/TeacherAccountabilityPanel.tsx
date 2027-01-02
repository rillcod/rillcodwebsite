'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import type { TeacherClassDetail, TeacherWorkloadCard } from '@/app/api/admin/accountability/teachers/route';
import { createClient } from '@/lib/supabase/client';
import { buildSchemeHref } from '@/lib/curriculum/href';
import { ArrowPathIcon, ChevronDownIcon } from '@/lib/icons';
import type { TraceLink } from './OverviewTab';
import type { TermAddress } from './TermExplorer';
import { BTN, CARD, FIELD, ResultBar, TONE, learners } from './look';

type Payload = { term_context?: { academic_year: string; term_label: string } | null; teachers: TeacherWorkloadCard[] };
type Show = 'all' | 'quiet' | 'working' | 'done' | 'idle';
type Order = 'work' | 'signin' | 'results' | 'scheme' | 'register' | 'name';

const QUIET_DAYS = 7;
const bar = (t: { true_students: number; published: number; drafts: number; missing: number }) => ({ here: t.true_students, published: t.published, waiting: t.drafts, none: t.missing, fresh: t.true_students - t.published - t.drafts - t.missing });
const quiet = (t: Pick<TeacherWorkloadCard, 'days_since_active'>) => t.days_since_active === null || t.days_since_active >= QUIET_DAYS;
type Waiting = Pick<TeacherWorkloadCard, 'to_check' | 'missing' | 'drafts'> & Partial<Pick<TeacherWorkloadCard, 'weeks_open' | 'classes_without_topics'>>;
const work = (t: Waiting) => t.to_check + t.missing + t.drafts + (t.weeks_open ?? 0) + (t.classes_without_topics ?? 0);
/** Every teacher is in exactly one: gone quiet with work waiting, working through it, finished, or given nobody to teach. */
export function paceOf(t: Waiting & Pick<TeacherWorkloadCard, 'days_since_active' | 'true_students'>): Exclude<Show, 'all'> {
  if (work(t) > 0) return quiet(t) ? 'quiet' : 'working';
  return t.true_students > 0 ? 'done' : 'idle';
}
const SHOWS: Record<Show, { label: string; about: string; tone: string }> = {
  quiet: { label: 'Behind and quiet', about: `Work is waiting, not signed in for ${QUIET_DAYS} days or more`, tone: 'text-rose-700 dark:text-rose-300' },
  working: { label: 'Working, not finished', about: 'Signed in this week, work still waiting', tone: 'text-amber-800 dark:text-amber-300' },
  done: { label: 'Up to date', about: 'Everyone checked, results published, every past week ticked as taught', tone: 'text-emerald-700 dark:text-emerald-300' },
  idle: { label: 'Nobody to teach', about: 'No learners in their classes', tone: 'text-foreground' },
  all: { label: 'Every teacher', about: '', tone: 'text-foreground' },
};
const share = (t: TeacherWorkloadCard) => (t.true_students ? t.published / t.true_students : 2);
const ORDERS: Record<Order, { label: string; by: (a: TeacherWorkloadCard, b: TeacherWorkloadCard) => number }> = {
  work: { label: 'Most work waiting first', by: (a, b) => work(b) - work(a) },
  signin: { label: 'Longest away first', by: (a, b) => (b.days_since_active ?? 99999) - (a.days_since_active ?? 99999) },
  results: { label: 'Fewest results published first', by: (a, b) => share(a) - share(b) },
  scheme: { label: 'Most weeks not ticked first', by: (a, b) => b.weeks_open - a.weeks_open },
  register: { label: 'Fewest registers marked first', by: (a, b) => a.attendance_days_14d - b.attendance_days_14d },
  name: { label: 'By name', by: () => 0 },
};
export const lastSeen = (days: number | null) => (days === null ? 'Never signed in' : days === 0 ? 'Signed in today' : days === 1 ? 'Signed in yesterday' : `Signed in ${days} days ago`);
const RESULT = { not_due: ['None expected yet', 'text-muted-foreground'], published: ['Published', TONE.good], draft: ['Written, not published', TONE.warn], missing: ['No result yet', TONE.bad] } as const;

/** What this teacher still has to do, in the words the reminder uses. No register is asked for in the holiday. */
export function waitingFor(t: Pick<TeacherWorkloadCard, 'to_check' | 'missing' | 'drafts'> & Partial<Pick<TeacherWorkloadCard, 'attendance_days_14d' | 'classes_without_content' | 'true_students' | 'weeks_open' | 'classes_without_topics'>>, holiday = false): string[] {
  const some = (n: number, one: string, many: string) => (n > 0 ? [`${n} ${n === 1 ? one : many}`] : []);
  return [
    ...some(t.to_check, 'learner from last session to check', 'learners from last session to check'),
    ...some(t.missing, 'learner with no result', 'learners with no result'),
    ...some(t.drafts, 'result written but not published', 'results written but not published'),
    ...some(t.weeks_open ?? 0, 'past week of the scheme not ticked as taught', 'past weeks of the scheme not ticked as taught'),
    ...some(t.classes_without_topics ?? 0, 'class with no topics for the term', 'classes with no topics for the term'),
    ...some(t.classes_without_content ?? 0, 'class with no lesson prepared', 'classes with no lesson prepared'),
    ...(!holiday && (t.true_students ?? 0) > 0 && t.attendance_days_14d === 0 ? ['no register marked in the last 14 days'] : []),
  ];
}

/** The one reminder from the office. It waits inside the app; no email or WhatsApp goes out. */
export async function remindTeacher(id: string, waiting: string[]): Promise<boolean> {
  const { error } = await createClient().from('notifications').insert({
    user_id: id, title: 'A reminder from the office', message: `Please look at these: ${waiting.join('; ')}.`,
    type: 'warning', source_type: 'accountability', action_url: '/dashboard/classes',
  });
  return !error;
}

function ClassBlock({ one }: { one: TeacherClassDetail }) {
  return (
    <details className="group/class rounded-xl border border-border bg-background">
      <summary className="grid min-h-11 cursor-pointer list-none grid-cols-1 gap-2 p-3 sm:grid-cols-2 sm:items-center [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block break-words font-semibold text-foreground">{one.class_name}</span>
          <span className="block text-xs text-muted-foreground">{[one.school_name ?? 'No school', `${learners(one.true_students)} here`, one.to_check ? `${one.to_check} to check` : null].filter(Boolean).join(', ')}</span>
          {one.scheme && <span className={`block text-xs font-semibold ${one.scheme.no_topics || one.scheme.open ? TONE.bad : TONE.good}`}>{one.scheme.no_topics ? 'Scheme: no topics for the term' : `Scheme: ${one.scheme.taught} of ${one.scheme.total} weeks ticked as taught`}</span>}
          <span className="block text-xs text-muted-foreground">{one.content.verdict}</span>
        </span>
        <ResultBar f={bar(one)} />
      </summary>
      <div className="border-t border-border">
        {one.students.length > 0 && (
          <ul className="divide-y divide-border">
            {one.students.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-4 px-3 py-2 text-sm">
                <span className="min-w-0 break-words text-foreground">{s.full_name || 'No name'}</span>
                <span className={`font-semibold ${RESULT[s.report_status][1]}`}>{RESULT[s.report_status][0]}{s.overall_grade ? `, ${s.overall_grade}` : ''}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="flex flex-wrap gap-x-4 border-t border-border px-3 text-sm font-semibold">
          <Link href={`/dashboard/classes/${one.class_id}`} className="inline-flex min-h-11 items-center text-primary hover:underline">Open the class</Link>
          <Link href={buildSchemeHref({ schoolId: one.school_id, classId: one.class_id })} className="inline-flex min-h-11 items-center text-primary hover:underline">Scheme of work</Link>
          {one.to_check > 0 && <Link href={`/dashboard/classes/${one.class_id}?operation=roster`} className="inline-flex min-h-11 items-center text-primary hover:underline">Check {one.to_check}</Link>}
          <Link href={`/dashboard/attendance?class_id=${one.class_id}`} className="inline-flex min-h-11 items-center text-primary hover:underline">Register</Link>
        </p>
      </div>
    </details>
  );
}

function TeacherCard({ teacher: t, holiday, remind, sending, traceLink, termsLink }: { traceLink: TraceLink; termsLink: (to: TermAddress) => string; teacher: TeacherWorkloadCard; holiday: boolean; remind: () => void; sending: boolean }) {
  const [open, setOpen] = useState(false);
  const waiting = waitingFor(t, holiday);
  // The bar already says how many are written and not written. The list says only what the bar cannot.
  const besides = waitingFor({ ...t, to_check: 0, missing: 0, drafts: 0 }, holiday);
  return (
    <article className={`${CARD} p-4`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h3 className="break-words text-base font-bold text-foreground">{t.full_name || 'No name'}{t.is_active ? '' : ' (account off)'}</h3>
          <p className={`text-xs ${quiet(t) ? `font-semibold ${TONE.bad}` : 'text-muted-foreground'}`}>{lastSeen(t.days_since_active)}</p>
        </div>
        <span className={`rounded-lg px-2 py-1 text-xs font-semibold ${{ done: 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300', quiet: 'bg-rose-500/10 text-rose-700 dark:text-rose-300', working: 'bg-amber-500/10 text-amber-900 dark:text-amber-200', idle: 'bg-muted text-foreground' }[paceOf(t)]}`}>{SHOWS[paceOf(t)].label}</span>
      </div>
      <dl className="my-3 grid grid-cols-3 gap-x-3 gap-y-3 sm:grid-cols-6">
        {([
          [t.true_students, 'learners here'], [t.class_count, t.class_count === 1 ? 'class' : 'classes'],
          [t.weeks_taught === null ? '?' : `${t.weeks_taught}/${t.weeks_total}`, t.weeks_taught === null ? 'weeks taught, not read' : 'weeks taught'],
          [t.attendance_days_14d, 'days marked, last 14'], [t.cbt_exams_count, 'exams open'],
          [`${t.content_released_pct}%`, 'of lessons opened'],
        ] as const).map(([value, label]) => (
          <div key={label} className="flex flex-col-reverse justify-end"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-xl font-bold tabular-nums text-foreground">{value}</dd></div>
        ))}
      </dl>
      <ResultBar f={bar(t)} />
      {t.to_check > 0 && <p className="mt-3 rounded-xl bg-sky-500/10 p-3 text-sm text-foreground">{t.to_check} {t.to_check === 1 ? 'child' : 'children'} from last session: still here, or left? Not in the numbers above.</p>}
      {besides.length > 0 && <p className="mt-3 text-sm text-foreground">Also waiting: {besides.join(', ')}.</p>}
      {t.class_count > 0 && (
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={BTN}>
            {open ? 'Hide classes' : `See ${t.class_count === 1 ? 'the class' : `all ${t.class_count} classes`}`}
            <ChevronDownIcon aria-hidden className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
          <Link href={traceLink({ teacher: t.teacher_id })} className={BTN}>See the names</Link>
          <Link href={termsLink({ teacher: t.teacher_id })} className={BTN}>Other years and terms</Link>
          {waiting.length > 0 && <button type="button" disabled={sending} onClick={remind} className={BTN}>{sending ? 'Sending…' : 'Remind in the app'}</button>}
        </div>
      )}
      {open && <div className="mt-3 space-y-2">{t.classes.map((one) => <ClassBlock key={one.class_id} one={one} />)}</div>}
    </article>
  );
}

const cell = (value: unknown) => {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export default function TeacherAccountabilityPanel({ holiday = false, traceLink, termsLink }: { holiday?: boolean; traceLink: TraceLink; termsLink: (to: TermAddress) => string }) {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState<Show>('all');
  const [search, setSearch] = useState('');
  const [order, setOrder] = useState<Order>('work');
  const [sending, setSending] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch('/api/admin/accountability/teachers');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'The teachers could not be read.');
      setData(json);
    } catch (e) { setError(e instanceof Error ? e.message : 'The teachers could not be read.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const teachers = useMemo(() => data?.teachers ?? [], [data]);
  const list = teachers.filter((t) => (show === 'all' || paceOf(t) === show) && `${t.full_name ?? ''} ${t.email ?? ''} ${t.classes.map((c) => `${c.class_name} ${c.school_name ?? ''}`).join(' ')}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => ORDERS[order].by(a, b) || (a.full_name ?? '').localeCompare(b.full_name ?? ''));

  const remind = async (t: TeacherWorkloadCard) => {
    setSending(t.teacher_id);
    const sent = await remindTeacher(t.teacher_id, waitingFor(t, holiday));
    setSending(null);
    if (!sent) toast.error('The reminder could not be sent. Please try again.');
    else toast.success(`${t.full_name || 'The teacher'} will see it in the app.`);
  };

  const download = () => {
    const head = ['Teacher', 'How they stand', 'Email', 'Classes', 'Learners here', 'Learners to check', 'Left', 'Results published', 'Written, not published', 'No result yet', 'Weeks taught', 'Weeks in the scheme', 'Past weeks not ticked', 'Classes with no topics', 'Lesson work prepared (%)', 'Lesson work opened (%)', 'Days of register, last 14', 'Exams open', 'Slides', 'Days since sign-in'];
    const rows = list.map((t) => [t.full_name, SHOWS[paceOf(t)].label, t.email, t.class_count, t.true_students, t.to_check, t.withdrawn, t.published, t.drafts, t.missing, t.weeks_taught ?? 'not read', t.weeks_total, t.weeks_open, t.classes_without_topics, t.content_prepared_pct, t.content_released_pct, t.attendance_days_14d, t.cbt_exams_count, t.study_materials_count, t.days_since_active ?? 'Never']);
    const url = URL.createObjectURL(new Blob([`\uFEFF${[head, ...rows].map((row) => row.map(cell).join(',')).join('\n')}`], { type: 'text/csv;charset=utf-8;' }));
    Object.assign(document.createElement('a'), { href: url, download: `rillcod-teachers-work-${new Date().toISOString().slice(0, 10)}.csv` }).click();
    URL.revokeObjectURL(url);
  };

  if (error) return <p role="alert" className={`${CARD} p-4 text-sm text-foreground`}>{error} <button type="button" onClick={() => void load()} className="min-h-11 font-semibold text-primary">Try again</button></p>;
  if (!data) return <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground"><ArrowPathIcon className="h-5 w-5 animate-spin text-primary" /> Reading each teacher&apos;s classes…</p>;

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{data.term_context ? `${data.term_context.term_label} ${data.term_context.academic_year}. ` : ''}Results, lessons, exams and weeks taught are only for this term. Older terms are under “Other years and terms”.</p>
      <div role="group" aria-label="How teachers are doing" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {(['quiet', 'working', 'done', 'idle'] as const).map((key) => (
          <button key={key} type="button" aria-pressed={show === key} onClick={() => setShow(show === key ? 'all' : key)} className={`${CARD} p-3 text-left hover:border-primary/50 sm:p-4 ${show === key ? 'border-primary ring-1 ring-primary/40' : ''}`}>
            <span className={`block text-2xl font-bold tabular-nums ${SHOWS[key].tone}`}>{teachers.filter((t) => paceOf(t) === key).length}</span>
            <span className="block text-sm font-semibold text-foreground">{SHOWS[key].label}</span>
            <span className="block text-xs text-muted-foreground">{SHOWS[key].about}</span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Find a teacher" placeholder="Teacher, class or school" className={FIELD} />
        <select value={order} onChange={(e) => setOrder(e.target.value as Order)} aria-label="Order of teachers" className={FIELD}>
          {(Object.keys(ORDERS) as Order[]).map((key) => <option key={key} value={key}>{ORDERS[key].label}</option>)}
        </select>
        <button type="button" onClick={download} disabled={!list.length} className={BTN}>Download for Excel</button>
      </div>
      {list.length === 0 && <p className={`${CARD} p-6 text-sm text-muted-foreground`}>No teacher matches.</p>}
      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-2">
        {list.map((t) => <TeacherCard key={t.teacher_id} traceLink={traceLink} termsLink={termsLink} teacher={t} holiday={holiday} remind={() => void remind(t)} sending={sending === t.teacher_id} />)}
      </div>
    </div>
  );
}
