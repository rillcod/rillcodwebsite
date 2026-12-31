'use client';

import Link from 'next/link';
import { AllDone, CARD, DayPartly, DayProblem, DayWaiting, DoNow, ThenDo } from '@/components/learning/DayParts';
import { ClassSwitch, useLearnerClass } from '@/components/learning/ClassSwitch';
import { useMyDay } from '@/components/learning/useMyDay';
import { MyCertificatesLink } from '@/components/certificates/MyCertificatesLink';
import { useAuth } from '@/contexts/auth-context';
import { kidLook } from '@/lib/learning/today';

/** A learner's first page: one thing to do now, what comes after it, and how they are doing. */
export default function StudentDashboard() {
  const { profile } = useAuth();
  const { classId, places, choose } = useLearnerClass(profile?.class_id);
  const { day, state, partly, retry } = useMyDay(profile?.id, classId);
  const kid = kidLook(profile?.grade_level);
  const hello = <h1 className="text-3xl font-bold sm:text-4xl">Hello, {profile?.full_name?.split(' ')[0] ?? 'friend'} {kid && <span aria-hidden="true" className="kid-wave">👋</span>}</h1>;

  if (state === 'loading' || !day) return <div className="space-y-6 p-4 sm:p-6">{hello}{state === 'problem' ? <DayProblem retry={retry} /> : <DayWaiting />}</div>;
  if (state === 'problem') return <div className="space-y-6 p-4 sm:p-6">{hello}<DayProblem retry={retry} /></div>;

  const [first, ...rest] = day.tasks;
  const later = day.exams.filter((exam) => !exam.session_status && !day.tasks.some((task) => task.key === `exam-${exam.id}`));
  const sat = day.exams.filter((exam) => exam.session_status && exam.session_status !== 'in_progress').slice(0, 4);
  return (
    <div className="space-y-8 p-4 sm:p-6">
      <div className="space-y-4">{hello}<ClassSwitch places={places} classId={classId} choose={choose} /></div>
      {partly && <DayPartly retry={retry} />}
      {first ? <DoNow task={first} kid={kid} /> : classId ? <AllDone kid={kid} /> : <section className={`${CARD} space-y-2`}><h2 className="text-xl font-bold">You are not in a class yet</h2><p>Ask your teacher to add you to your class. Your lessons show here after that.</p></section>}
      <ThenDo tasks={rest} kid={kid} />
      <MyCertificatesLink kid={kid} />

      {day.materials.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-bold">Read this before your exam</h2>
          {day.lock.locked && <p>These are closed while “{day.lock.examTitle || 'your exam'}” is on. They open again when it ends.</p>}
          <ul className="grid gap-3 md:grid-cols-2">{day.materials.map((one) => { const words = <><span className="block break-words font-bold">{one.title}</span><span className="block text-muted-foreground">From the lesson {one.lessonTitle}{one.examTitle && `, for ${one.examTitle}`}</span></>; return <li key={one.id}>{day.lock.locked ? <div className={`${CARD} h-full`}>{words}</div> : <Link href={`/dashboard/lessons/${one.lessonId}`} className={`${CARD} block h-full`}>{words}</Link>}</li>; })}</ul>
        </section>
      )}

      {later.length + sat.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-bold">My exams</h2>
          <ul className="grid gap-3 md:grid-cols-2">
            {later.map((exam) => <li key={exam.id}><Link href={`/dashboard/cbt/${exam.id}`} className={`${CARD} block h-full`}><span className="block break-words font-bold">{exam.title}</span><span>Opens {new Date(exam.start_date!).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })}</span></Link></li>)}
            {sat.map((exam) => <li key={exam.id}><Link href={`/dashboard/cbt/${exam.id}`} className={`${CARD} block h-full`}><span className="block break-words font-bold">{exam.title}</span><span>{exam.session_status === 'pending_grading' || exam.session_score === null ? 'Your teacher is marking it' : `You got ${exam.session_score}%`}</span></Link></li>)}
          </ul>
        </section>
      )}

      {day.marks.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-bold">My marks</h2>
          <ul className={`${CARD} space-y-4`}>{day.marks.map((mark) => <li key={mark.id}><div className="flex justify-between gap-4 text-lg"><span className="min-w-0 break-words">{mark.title}</span><strong className="shrink-0">{mark.percent}%</strong></div><div aria-hidden="true" className="mt-1 h-3 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${mark.percent >= 50 ? 'bg-emerald-600' : 'bg-amber-500'}`} style={{ width: `${mark.percent}%` }} /></div></li>)}</ul>
          {day.handedIn.all > 0 && <p>You handed in {day.handedIn.sent} of {day.handedIn.all} pieces of work.</p>}
        </section>
      )}

      <nav aria-label="My pages" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {([['Continue learning', '/dashboard/learning', '🚀'], ['My assignments', '/dashboard/assignments', '📒'], ['My projects', '/dashboard/projects', '🛠️'], ['My grades', '/dashboard/grades', '⭐']] as const).map(([label, href, picture]) => (
          <Link key={href} href={href} className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-3xl border border-border bg-card p-4 text-center font-bold">{kid && <span aria-hidden="true" className="text-3xl">{picture}</span>}{label}</Link>
        ))}
      </nav>
    </div>
  );
}
