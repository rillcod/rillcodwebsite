'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { ArrowLeftIcon } from '@/lib/icons';
import { buildClassTeachingHref, buildFlashcardsHref, buildLessonSlidesHref, buildLiveSessionHref } from '@/lib/curriculum/href';

type Week = {
  classId: string; className: string; schoolId: string | null; programId: string | null; courseId: string | null; planId: string;
  week: number; session: number | null; topic: string;
  lesson: string | null; slides: boolean; cards: string | null; assignment: string | null; project: string | null;
  /** Items learners cannot see yet. */
  waiting?: number; shared?: boolean; progress?: { total: number; started: number; finished: number } | null;
};
export type WeekItem = 'lesson' | 'slides' | 'cards' | 'assignment' | 'project';

export function weekLinks(week: Week): Array<{ item: WeekItem | 'live'; label: string; href: string | null }> {
  return [
    { item: 'lesson', label: 'Lesson', href: week.lesson && `/dashboard/lessons/${week.lesson}` },
    { item: 'slides', label: 'Slides', href: week.lesson && week.slides ? buildLessonSlidesHref({ lessonId: week.lesson, returnClassId: week.classId }) : null },
    { item: 'cards', label: 'Practice cards', href: week.cards && buildFlashcardsHref({ deckId: week.cards, classId: week.classId, courseId: week.courseId, lessonId: week.lesson, lessonPlanId: week.planId, topic: week.topic }) },
    { item: 'assignment', label: 'Assignment', href: week.assignment && `/dashboard/assignments/${week.assignment}` },
    { item: 'project', label: 'Project', href: week.project && `/dashboard/projects/${week.project}` },
    { item: 'live', label: 'Live class', href: buildLiveSessionHref({ title: `Week ${week.week}: ${week.topic}`, classId: week.classId, courseId: week.courseId, schoolId: week.schoolId, lessonPlanId: week.planId, lessonId: week.lesson, week: week.week, session: week.session }) },
  ];
}

/**
 * On a lesson, project, assignment or card page: the way back to its week, and the other items of that week.
 * After a register or in a live class it is asked for by plan. Sharing sits here, so it is done where the lesson is. Staff only.
 */
export function WeekStrip({ kind, id, current, at, newTab }: {
  kind: 'lesson' | 'assignment' | 'cards' | 'plan'; id: string; current?: WeekItem;
  /** For kind "plan". */ at?: { week: number; session: number };
  /** Leaves the page that is open where it is. */ newTab?: boolean;
}) {
  const { profile } = useAuth();
  const staff = ['admin', 'teacher', 'school'].includes(profile?.role ?? '');
  const [week, setWeek] = useState<Week | null>(null);
  const [sharing, setSharing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const target = newTab ? '_blank' : undefined;

  useEffect(() => {
    if (!staff || !id) return;
    let left = false;
    fetch(`/api/teaching/week-items?kind=${kind}&id=${encodeURIComponent(id)}${at ? `&week=${at.week}&session=${at.session}` : ''}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => { if (!left) setWeek(json?.data ?? null); })
      .catch(() => { if (!left) setWeek(null); });
    return () => { left = true; };
  }, [staff, kind, id, at?.week, at?.session, again]); // eslint-disable-line react-hooks/exhaustive-deps

  const share = async () => {
    if (!week) return;
    setSharing(true); setProblem(null);
    try {
      const res = await fetch(`/api/classes/${week.classId}/teaching-workspace`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'release_week', lesson_plan_id: week.planId, week_number: week.week, session: week.session ?? 1 }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'It was not shared. Try again.');
      setAgain((n) => n + 1);
    } catch (error) { setProblem((error as Error).message); } finally { setSharing(false); }
  };

  if (!week) return null;
  const links = weekLinks(week).filter((link) => link.item !== 'live' || (profile?.role !== 'school' && !newTab && !at));
  return (
    <nav aria-label="This week of the class" className="rounded-2xl border border-border bg-card p-3">
      <Link target={target} href={buildClassTeachingHref({ classId: week.classId, courseId: week.courseId, week: week.week, session: week.session })} className="flex min-h-11 items-center gap-3 text-foreground hover:text-primary">
        <ArrowLeftIcon className="h-4 w-4 shrink-0" />
        <span className="min-w-0">
          <span className="block text-sm font-bold leading-tight">Week {week.week}: {week.topic}</span>
          <span className="block truncate text-xs text-muted-foreground">{week.className}</span>
        </span>
      </Link>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {links.map(({ item, label, href }) => item === current ? (
          <span key={item} aria-current="page" className="inline-flex min-h-9 items-center rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground">{label}</span>
        ) : href ? (
          <Link key={item} href={href} target={target} className="inline-flex min-h-9 items-center rounded-lg border border-border bg-background px-3 text-xs font-bold text-foreground hover:border-primary/50">{label}</Link>
        ) : (
          <span key={item} title="Not prepared yet" className="inline-flex min-h-9 items-center rounded-lg border border-dashed border-border px-3 text-xs text-muted-foreground">{label}</span>
        ))}
      </div>
      {!!week.waiting && profile?.role !== 'school' && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <p className="text-sm text-foreground">{week.shared ? 'Learners cannot see all of this week yet.' : 'Learners cannot see this week yet. Look at it, then share it.'}</p>
          <button type="button" disabled={sharing} onClick={() => void share()} className="min-h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{sharing ? 'Sharing…' : 'Share with learners'}</button>
        </div>
      )}
      {problem && <p role="alert" className="mt-2 text-sm text-rose-600 dark:text-rose-400">{problem}</p>}
      {week.progress && week.progress.total > 0 && (
        <p className="mt-3 border-t border-border pt-3 text-sm text-muted-foreground">{week.progress.finished} of {week.progress.total} learners finished this lesson{week.progress.started ? `, ${week.progress.started} started` : ''}.</p>
      )}
    </nav>
  );
}
