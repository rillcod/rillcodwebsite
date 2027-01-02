'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import MyProgressPanel from '@/components/engagement/MyProgressPanel';
import { ClassSwitch, useLearnerClass } from '@/components/learning/ClassSwitch';
import { CARD, DayPartly, DayProblem, DayWaiting, MAIN } from '@/components/learning/DayParts';
import { useMyDay } from '@/components/learning/useMyDay';
import ClassReplays from '@/components/live-session/ClassReplays';
import { TeamCard } from '@/components/projects/MyProjects';
import { useAuth } from '@/contexts/auth-context';
import { academicWeekNumber } from '@/lib/academic/week-package';
import { kidLook } from '@/lib/learning/today';

const PARTS = [['lesson', 'Learn', '📖'], ['slides', 'Look', '🖼️'], ['practice', 'Practise', '🃏'], ['assignment', 'Do', '✏️'], ['project', 'Make', '🛠️']] as const;

/** This week's lesson as a short path, then the team, the weeks before and the learner's own progress. */
export default function StudentLearningPage() {
  const { profile, loading, profileLoading } = useAuth();
  const { classId, places, choose } = useLearnerClass(profile?.class_id);
  const { day, state, partly, retry } = useMyDay(profile?.role === 'student' ? profile.id : undefined, classId);
  const kid = kidLook(profile?.grade_level);
  const week = day?.pack.week ?? null;
  const earlier = useMemo(() => {
    const groups = new Map<number, any[]>();
    for (const lesson of day?.pack.lessons ?? []) {
      const at = academicWeekNumber(lesson);
      if (at != null && at !== week) groups.set(at, [...(groups.get(at) ?? []), lesson]);
    }
    return [...groups].sort((a, b) => b[0] - a[0]);
  }, [day, week]);

  const page = (inside: React.ReactNode) => <main className="mobile-page-root min-h-screen bg-background text-foreground"><div className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6"><h1 className="text-3xl font-bold sm:text-4xl">My lessons</h1>{inside}</div></main>;
  if (!loading && !profileLoading && !profile) return page(<div className={`${CARD} space-y-3`}><p>Please sign in again.</p><a href="/login" className={MAIN}>Sign in</a></div>);
  if (profile && profile.role !== 'student') return page(<div className={`${CARD} space-y-3`}><p>This page is for learners. Yours is My Classes.</p><Link href="/dashboard/classes" className={MAIN}>Open My Classes</Link></div>);
  if (state === 'problem') return page(<DayProblem retry={retry} />);
  if (!day) return page(<DayWaiting />);

  const lessons = day.pack.thisWeekLessons;
  const next = lessons.find((lesson: any) => !day.done.has(lesson.id));
  return page(<>
    <ClassSwitch places={places} classId={classId} choose={choose} />
    {partly && <DayPartly retry={retry} />}
    {day.lock.locked && <section className="space-y-3 rounded-3xl border-2 border-amber-500 bg-amber-500/10 p-5"><h2 className="text-xl font-bold">An exam is on</h2><p>Your notes and the lesson helper are closed until “{day.lock.examTitle || 'your exam'}” ends.</p><Link href="/dashboard/cbt" className={MAIN}>Go to my exam</Link></section>}

    <section aria-labelledby="this-week" className="space-y-4">
      <h2 id="this-week" className="text-xl font-bold">{week ? `Week ${week}` : 'This week'}</h2>
      {!lessons.length && <div className={`${CARD} space-y-1`}><p className="text-lg font-bold">Your teacher has not shared a week yet.</p><p className="text-muted-foreground">Your lesson shows here when it opens. You can still practise below.</p></div>}
      {lessons.map((lesson: any, i: number) => {
        const finished = day.done.has(lesson.id);
        const parts = PARTS.filter(([key]) => lesson.learner_package?.[key] === true);
        return (
          <article key={lesson.id} style={{ '--i': i } as React.CSSProperties} className={`kid-pop space-y-5 rounded-3xl border-2 bg-card p-5 sm:p-6 ${finished ? 'border-emerald-600' : lesson.id === next?.id ? 'border-primary' : 'border-border'}`}>
            <h3 className={`break-words font-bold leading-tight ${kid ? 'text-3xl' : 'text-2xl'}`}>{lesson.title}</h3>
            <ol aria-label="What is in this lesson" className="flex flex-wrap gap-2">
              {parts.map(([key, label, picture], at) => <li key={key} className="flex min-w-16 flex-1 flex-col items-center gap-1 rounded-2xl bg-sky-500/10 px-2 py-3 text-center font-semibold sm:flex-none sm:px-5"><span aria-hidden="true" className={kid ? 'text-3xl' : 'text-lg font-bold'}>{kid ? picture : at + 1}</span>{label}</li>)}
            </ol>
            {finished && <p className="text-lg font-bold">{kid && <span aria-hidden="true">✅ </span>}You finished this lesson. Well done.</p>}
            <Link href={`/dashboard/lessons/${lesson.id}`} className={finished ? 'inline-flex min-h-12 w-full items-center justify-center rounded-2xl border border-border bg-background px-6 text-base font-bold sm:w-auto' : `${MAIN} min-h-14 text-lg`}>{finished ? 'Read it again' : 'Open my lesson'}</Link>
          </article>
        );
      })}
    </section>

    {day.team && <section className="space-y-3"><h2 className="text-xl font-bold">My team</h2><TeamCard team={day.team} /></section>}

    <nav aria-label="More to do" className="space-y-3">
      <h2 className="text-xl font-bold">More to do</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {([[day.cards ? `Practice cards (${day.cards})` : 'Practice cards', '/dashboard/flashcards', '🃏'], ['My assignments', '/dashboard/assignments', '📒'], ['My projects', '/dashboard/projects', '🛠️'], ['Playground', '/dashboard/playground', '💻'], ['Slides', '/dashboard/slides', '🖼️'], ['What we learn this term', '/dashboard/scheme-of-work', '🗺️']] as const).map(([label, href, picture]) => (
          <Link key={href} href={href} className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-3xl border border-border bg-card p-3 text-center font-bold">{kid && <span aria-hidden="true" className="text-3xl">{picture}</span>}{label}</Link>
        ))}
      </div>
    </nav>

    <ClassReplays heading="Watch a class again" />

    <Link href="/dashboard/feedback?about=praise" className="flex min-h-11 items-center text-sm font-semibold text-primary hover:underline">How are your classes? Tell us what you like</Link>

    {earlier.length > 0 && (
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Weeks before</h2>
        <ul className={`${CARD} divide-y divide-border !py-1`}>{earlier.flatMap(([at, list]) => list.map((lesson) => <li key={lesson.id}><Link href={`/dashboard/lessons/${lesson.id}`} className="flex min-h-14 items-center justify-between gap-4 py-2"><span className="min-w-0 break-words"><span className="text-muted-foreground">Week {at}. </span><strong>{lesson.title}</strong></span><span className={`shrink-0 text-sm font-bold ${day.done.has(lesson.id) ? 'text-emerald-800 dark:text-emerald-300' : 'text-primary'}`}>{day.done.has(lesson.id) ? 'Finished' : 'Open'}</span></Link></li>))}</ul>
      </section>
    )}

    <MyProgressPanel />
  </>);
}
