'use client';

import Link from 'next/link';
import { periodSteps } from '@/lib/academic/week-periods';
import type { Meeting } from '@/lib/timetable/class-times';

/** What each lesson day of the week is for. The days come from the timetable, so nobody sets them twice. */
export function WeekPeriods({ periods, schoolId, topic, week, project, canEdit }: {
  /** Null when the timetable could not be read. */ periods: Meeting[] | null | undefined;
  schoolId?: string | null; topic: string; week: number; canEdit: boolean;
  /** The project of this week, or its assignment when there is none. */
  project: { title: string; href: string; kind: 'project' | 'assignment' } | null;
}) {
  if (!periods) return null;
  if (!periods.length) {
    return canEdit ? (
      <p className="flex flex-wrap items-center gap-x-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm text-foreground">
        <span>No lesson days saved for this class yet, so it counts as one period a week.</span>
        <Link href={`/dashboard/timetable${schoolId ? `?school_id=${schoolId}` : ''}`} className="inline-flex min-h-11 items-center font-semibold text-primary">Add the days</Link>
      </p>
    ) : null;
  }
  return (
    <ol aria-label={`Periods in week ${week}`} className={`grid gap-2 ${periods.length > 1 ? 'sm:grid-cols-2' : ''}`}>
      {periodSteps(periods).map((step) => (
        <li key={step.period} className={`rounded-xl border px-4 py-3 text-sm ${step.job === 'lesson' ? 'border-sky-500/40 bg-sky-500/10' : 'border-emerald-500/40 bg-emerald-500/10'}`}>
          <span className="block font-bold text-foreground">{periods.length > 1 ? `Period ${step.period}, ` : ''}{step.when}</span>
          {step.job === 'lesson' ? <span className="block break-words text-foreground">Teach: {topic}</span>
            : project ? <span className="block break-words text-foreground">Learners work on the {project.kind}: <Link href={project.href} className="font-semibold text-primary">{project.title}</Link></span>
            : <span className="block text-foreground">Learners work on their team project</span>}
        </li>
      ))}
    </ol>
  );
}
