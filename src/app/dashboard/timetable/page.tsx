'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { LessonTimes, putLessonTimes } from '@/components/classes/LessonTimes';
import { ThisWeekInScheme } from '@/components/curriculum/TermSchemeView';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';
import { useAuth } from '@/contexts/auth-context';
import { printHtml } from '@/lib/print/print-document';
import { clashesFor, dayRank, KIND_WORDS, sayClash, meetingsProblem, onThatDay, sayMeetings, sayTime, shortClass, WEEK, type ClassTimes, type Meeting } from '@/lib/timetable/class-times';
import { timetableHtml } from '@/lib/timetable/print-timetable';
import type { OpenHour } from '@/lib/special-programs/private-bookings';
import { schoolCalendarDate } from '@/lib/timetable/sessions-from-slots';

const niceDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const FEW = 6;

export default function TimetablePage() {
  const { profile, loading: authLoading } = useAuth();
  const role = profile?.role;
  const staff = role === 'admin' || role === 'teacher';
  const wantedSchool = useSearchParams().get('school_id') ?? '';
  const [classes, setClasses] = useState<ClassTimes[] | null>(null);
  const [hours, setHours] = useState<OpenHour[]>([]);
  const [error, setError] = useState('');
  const [teacher, setTeacher] = useState('');
  const [school, setSchool] = useState(wantedSchool);
  const [open, setOpen] = useState<ClassTimes | null>(null);
  const [busy, setBusy] = useState(false);
  const [every, setEvery] = useState(false);
  const [today, setToday] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await fetch('/api/class-times', { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data) throw new Error(json.error);
      setClasses(json.data);
      setHours(json.open ?? []);
    } catch (cause) {
      setError((cause instanceof Error && cause.message) || 'The timetable could not be opened. Please try again.');
    }
  }, []);
  useEffect(() => {
    if (authLoading || !profile?.id) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the date is read in the browser so the page matches the server
    setToday(schoolCalendarDate());
    void load();
  }, [authLoading, profile?.id, load]);

  const all = useMemo(() => classes ?? [], [classes]);
  const schools = useMemo(() => [...new Map(all.filter((c) => c.schoolId).map((c) => [c.schoolId!, c.school ?? 'School']))].sort((a, b) => a[1].localeCompare(b[1])), [all]);
  const teachers = useMemo(() => [...new Map([...all, ...hours].filter((c) => c.teacherId).map((c) => [c.teacherId!, c.teacher || 'Teacher']))].sort((a, b) => a[1].localeCompare(b[1])), [all, hours]);
  const seen = useMemo(() => all.filter((c) => (!school || c.schoolId === school) && (!teacher || c.teacherId === teacher)), [all, school, teacher]);
  // Hours still open for private lessons are shown on one teacher's week, not on everybody's.
  const openHours = role === 'teacher' ? hours : teacher && !school ? hours.filter((h) => h.teacherId === teacher) : [];
  const mixed = seen.some((c) => c.kind !== 'school');
  const manySchools = !school && schools.length > 1;
  const nameOf = (c: ClassTimes) => (manySchools ? c.name : shortClass(c.name));
  const missing = seen.filter((c) => !c.meetings.length);
  const ready = missing.filter((c) => c.guess && !meetingsProblem(c.guess.meetings));
  const now = seen.filter((c) => today && c.termStart && c.termEnd && today >= c.termStart && today <= c.termEnd);
  const next = seen.map((c) => c.termStart).filter((d): d is string => Boolean(d && today && d > today)).sort()[0];
  const lessonsToday = today ? seen.reduce((n, c) => n + onThatDay(c, today).length, 0) : 0;
  const todayName = today && (now.length || !next) ? WEEK[(new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7] : '';
  const days = WEEK.map((day) => ({
    day, lessons: seen.flatMap((c) => c.meetings.filter((m) => m.day === day).map((m) => ({ c, m }))).sort((a, b) => a.m.start.localeCompare(b.m.start) || a.c.name.localeCompare(b.c.name)),
    open: openHours.filter((h) => h.day === day),
  })).filter((d) => d.lessons.length || d.open.length);
  const wrong = useMemo(() => (staff ? seen.flatMap((c) => clashesFor(c, c.meetings, all, today).filter((x) => !x.together && c.name < x.other).map((x) => ({ c, x }))) : []), [staff, seen, all, today]);

  const save = async (list: Array<{ classId: string; meetings: Meeting[] }>) => {
    setBusy(true);
    try {
      const { saved, problem } = await putLessonTimes(list);
      if (saved.length) { toast.success(saved.length === 1 ? 'Saved.' : `${saved.length} classes saved.`); await load(); }
      if (problem) toast.error(problem);
      else setOpen(null);
    } catch { toast.error('The time was not saved. Check your internet and try again.'); }
    finally { setBusy(false); }
  };
  const print = () => printHtml(timetableHtml(seen, {
    title: teacher ? teachers.find(([id]) => id === teacher)?.[1] ?? 'Timetable' : role === 'admin' ? 'All schools' : profile?.full_name ?? 'Timetable', bySchool: role !== 'teacher' && !teacher,
    logo: `${window.location.origin}/logo.png`, date: niceDate(today),
  }));

  if (authLoading || (!classes && !error)) return <div className="p-4 sm:p-6"><p role="status" className="rounded-2xl border border-border bg-card p-10 text-center text-muted-foreground">Opening the timetable…</p></div>;

  return (
    <div className="mobile-page-root mx-auto max-w-6xl space-y-4 p-4 text-foreground sm:p-6">
      <header className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <h1 className="text-xl font-bold sm:text-2xl">Timetable</h1>
        {!error && <p className="text-base">
          {!seen.length && !openHours.length ? 'There are no running classes here yet.'
            : !seen.length ? 'No class yet. The hours below are open for private lessons.'
            : !seen.some((c) => c.meetings.length) ? (staff ? 'No class has a lesson time yet. Add them below, once for each class.' : 'Your lesson times are not set yet. We will show them here.')
              : !now.length ? (next ? `School is on holiday. Lessons start again on ${niceDate(next)}.` : 'School is on holiday.')
                : lessonsToday ? `${lessonsToday} ${lessonsToday === 1 ? 'lesson' : 'lessons'} today, ${todayName}.` : `No lessons today, ${todayName}.`}
        </p>}
        <div className="flex flex-wrap gap-2">
          {schools.length > 1 && (
            <select aria-label="School" value={school} onChange={(e) => { setSchool(e.target.value); setEvery(false); }} className="min-h-11 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-base sm:w-auto sm:max-w-sm sm:text-sm">
              <option value="">All schools</option>
              {schools.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          )}
          {role === 'admin' && teachers.length > 1 && (
            <select aria-label="Teacher" value={teacher} onChange={(e) => { setTeacher(e.target.value); setEvery(false); }} className="min-h-11 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-base sm:w-auto sm:max-w-sm sm:text-sm">
              <option value="">All teachers</option>
              {teachers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          )}
          <button type="button" className={PLAIN_BUTTON} disabled={!seen.some((c) => c.meetings.length)} onClick={print}>Print</button>
          {role === 'admin' && openHours.length > 0 && <Link href={`/dashboard/special-programs?edit=${openHours[0].pageId}`} className={PLAIN_BUTTON}>Change private lesson hours</Link>}
        </div>
        {error && <p role="alert" className="font-semibold">{error} <button type="button" className="min-h-11 text-primary font-semibold" onClick={() => void load()}>Try again</button></p>}
      </header>

      {wrong.length > 0 && (
        <section className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
          <h2 className="font-bold">One teacher in two places at the same time</h2>
          <ul className="mt-1 text-sm">{wrong.map(({ c, x }) => <li key={`${c.classId}${x.other}${x.day}${x.start}`}><button type="button" className="min-h-11 text-left" onClick={() => setOpen(c)}>{c.teacher}: {c.name} and {x.other}, {x.day} {sayTime(x.start)}. <span className="font-semibold text-primary">Change</span></button></li>)}</ul>
        </section>
      )}

      {staff && missing.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold">Classes with no lesson time ({missing.length})</h2>
            {ready.length > 1 && <button type="button" className={MAIN_BUTTON} disabled={busy} onClick={() => void save(ready.map((c) => ({ classId: c.classId, meetings: c.guess!.meetings })))}>{busy ? 'Saving…' : `Yes, save the ${ready.length} times we found`}</button>}
          </div>
          <p className="text-sm text-muted-foreground">Set it once. Registers, today’s lessons and the class page follow it, every term, until you change it.</p>
          <ul className="mt-2 divide-y divide-border">
            {[...missing].sort((a, b) => Number(Boolean(b.guess)) - Number(Boolean(a.guess))).slice(0, every ? undefined : FEW).map((c) => (
              <li key={c.classId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                <span className="min-w-0 flex-1 basis-56 break-words font-semibold">{nameOf(c)}
                  <span className="block text-sm font-normal text-muted-foreground">{c.guess ? `${c.guess.from === 'registers' ? 'Your registers say' : 'The class page says'} ${sayMeetings(c.guess.meetings)}` : 'We do not know the days yet'}</span>
                </span>
                <button type="button" className={PLAIN_BUTTON} disabled={busy} onClick={() => setOpen(c)}>{c.guess ? 'Check and save' : 'Add the days'}</button>
              </li>
            ))}
          </ul>
          {missing.length > FEW && <button type="button" className={`${PLAIN_BUTTON} mt-2 w-full`} onClick={() => setEvery((v) => !v)}>{every ? 'Show fewer' : `Show all ${missing.length}`}</button>}
        </section>
      )}

      {days.length > 0 && (
        <div className="grid items-start gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[...days].sort((a, b) => Number(b.day === todayName) - Number(a.day === todayName) || dayRank(a.day) - dayRank(b.day)).map(({ day, lessons, open: free }) => (
            <section key={day} className={`rounded-2xl border bg-card p-4 ${day === todayName ? 'border-primary' : 'border-border'}`}>
              <h2 className="font-bold">{day}{day === todayName && <span className="font-normal text-muted-foreground">, today</span>}</h2>
              <ul className="divide-y divide-border">
                {lessons.map(({ c, m }) => (
                  <li key={`${c.classId}${m.start}`} className="py-2.5">
                    <p className="flex flex-wrap items-center justify-between gap-x-2 text-sm font-semibold tabular-nums text-primary">{sayTime(m.start)} to {sayTime(m.end)}
                      {mixed && <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${c.kind === 'school' ? 'bg-muted text-foreground' : 'bg-primary text-primary-foreground'}`}>{KIND_WORDS[c.kind]}</span>}
                    </p>
                    <p className="break-words font-semibold">{nameOf(c)}</p>
                    <p className="break-words text-sm text-muted-foreground">{[role !== 'teacher' && c.teacher, m.room && `Room ${m.room}`].filter(Boolean).join(', ')}</p>
                    {staff && (
                      <p className="flex flex-wrap gap-x-5 text-sm font-semibold text-primary">
                        {day === todayName && now.includes(c) && <Link href={`/dashboard/attendance?class_id=${c.classId}`} className="inline-flex min-h-11 items-center text-primary font-semibold">Take the register</Link>}
                        <button type="button" onClick={() => setOpen(c)} className="min-h-11 text-primary font-semibold" aria-label={`Change the time of ${c.name}`}>Change</button>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
              {free.length > 0 && (
                <div className="mt-2 rounded-xl border border-dashed border-border p-3 text-sm">
                  <p className="font-semibold">Open for private lessons</p>
                  <p className="tabular-nums text-muted-foreground">{free.map((h) => sayTime(h.start)).join(', ')}</p>
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      <ThisWeekInScheme schoolId={role === 'admin' ? school : ''} />
      {open && <TimeSheet key={open.classId} klass={open} all={all} today={today} busy={busy} onClose={() => setOpen(null)} onSave={(meetings) => void save([{ classId: open.classId, meetings }])} />}
    </div>
  );
}

function TimeSheet({ klass, all, today, busy, onClose, onSave }: { klass: ClassTimes; all: ClassTimes[]; today: string; busy: boolean; onClose: () => void; onSave: (meetings: Meeting[]) => void }) {
  const [meetings, setMeetings] = useState<Meeting[]>(klass.meetings.length ? klass.meetings : klass.guess?.meetings ?? []);
  const problem = meetingsProblem(meetings);
  const clashes = problem ? [] : clashesFor(klass, meetings, all, today);
  const wrong = clashes.some((x) => !x.together);
  const had = klass.meetings.length > 0;
  return (
    <Sheet title={shortClass(klass.name)} note={[klass.school, klass.teacher].filter(Boolean).join('. ')} onClose={onClose}
      foot={<><button type="button" className={PLAIN_BUTTON} onClick={onClose}>Close</button>
        <button type="button" className={MAIN_BUTTON} disabled={busy || Boolean(problem) || wrong || (!meetings.length && !had)} onClick={() => onSave(meetings)}>{busy ? 'Saving…' : !meetings.length && had ? 'Take it off the timetable' : 'Save'}</button></>}>
      <p>Which days does this class meet?</p>
      <LessonTimes value={meetings} onChange={setMeetings} disabled={busy} />
      {meetings.length > 0 && <p aria-live="polite" className={problem ? 'text-muted-foreground' : 'font-semibold'}>{problem ?? sayMeetings(meetings)}</p>}
      {clashes.map((x) => (
        <p key={`${x.other}${x.day}${x.start}`} className={x.together ? 'text-muted-foreground' : 'font-semibold text-amber-800 dark:text-amber-300'}>
          {x.together ? `${klass.teacher} also has ${shortClass(x.other)} then. That is fine if they are taught together.` : sayClash(klass.teacher, x)}
        </p>
      ))}
    </Sheet>
  );
}
