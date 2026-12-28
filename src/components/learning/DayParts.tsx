'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { AcademicCapIcon, BoltIcon, BookOpenIcon, ClipboardDocumentListIcon, PencilSquareIcon, UserGroupIcon } from '@/lib/icons';
import type { Task } from '@/lib/learning/today';

export const CARD = 'rounded-3xl border border-border bg-card p-5';
export const MAIN = 'inline-flex min-h-12 w-full items-center justify-center rounded-2xl bg-primary px-6 text-base font-bold text-primary-foreground sm:w-auto';
const LOOK: Record<Task['kind'], [string, typeof BoltIcon, string]> = {
  exam: ['📝', AcademicCapIcon, 'border-amber-500/60 bg-amber-500/10'], fix: ['✏️', PencilSquareIcon, 'border-amber-500/60 bg-amber-500/10'], late: ['⏰', ClipboardDocumentListIcon, 'border-amber-500/60 bg-amber-500/10'],
  lesson: ['📖', BookOpenIcon, 'border-sky-500/60 bg-sky-500/10'], work: ['📒', ClipboardDocumentListIcon, 'border-sky-500/60 bg-sky-500/10'],
  team: ['🤝', UserGroupIcon, 'border-emerald-600/60 bg-emerald-500/10'], cards: ['🃏', BoltIcon, 'border-emerald-600/60 bg-emerald-500/10'],
};
/** A picture for younger learners, a quiet sign for older ones. */
const Sign = ({ kind, kid }: { kind: Task['kind']; kid: boolean }) => { const [picture, Icon] = LOOK[kind]; return kid ? <span aria-hidden="true" className="shrink-0 text-4xl">{picture}</span> : <Icon className="h-7 w-7 shrink-0" />; };
/** Team pages open without the dashboard, so they are ordinary links. */
const Go = ({ href, className, children }: { href: string; className: string; children: ReactNode }) => (href.startsWith('/dashboard') ? <Link href={href} className={className}>{children}</Link> : <a href={href} className={className}>{children}</a>);

/** The one thing to do now. */
export function DoNow({ task, kid }: { task: Task; kid: boolean }) {
  return (
    <section aria-label="Do this now" className="kid-pop space-y-4 rounded-3xl bg-primary p-6 text-primary-foreground sm:p-8">
      <p className="text-lg font-semibold">Do this now</p>
      <div className="flex items-start gap-4"><Sign kind={task.kind} kid={kid} /><div className="min-w-0"><h2 className={`break-words font-bold leading-tight ${kid ? 'text-3xl' : 'text-2xl'}`}>{task.title}</h2><p className="mt-1 text-lg">{task.about}</p></div></div>
      <Go href={task.href} className="inline-flex min-h-14 w-full items-center justify-center rounded-2xl bg-background px-8 text-lg font-bold text-foreground sm:w-auto">{task.button}</Go>
    </section>
  );
}

/** What comes after it. Every one is shown, so nothing waits out of sight. */
export function ThenDo({ tasks, kid }: { tasks: Task[]; kid: boolean }) {
  if (!tasks.length) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">After that</h2>
      <ul className="grid gap-3 md:grid-cols-2">
        {tasks.map((task, i) => (
          <li key={task.key} className="kid-pop" style={{ '--i': Math.min(i + 1, 8) } as React.CSSProperties}>
            <Go href={task.href} className={`flex h-full min-h-20 items-center gap-4 rounded-3xl border-2 p-4 ${LOOK[task.kind][2]}`}><Sign kind={task.kind} kid={kid} /><span className="min-w-0"><span className="block break-words text-lg font-bold">{task.title}</span><span className="block">{task.about}</span></span></Go>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AllDone({ kid }: { kid: boolean }) {
  return (
    <section className="kid-pop space-y-3 rounded-3xl border-2 border-emerald-600 bg-emerald-500/10 p-6 sm:p-8">
      {kid && <p aria-hidden="true" className="text-5xl">🎉</p>}
      <h2 className="text-2xl font-bold">You have finished everything</h2>
      <p className="text-lg">Nothing is waiting for you. Want to make something of your own?</p>
      <Link href="/dashboard/playground" className={MAIN}>Open the Playground</Link>
    </section>
  );
}

/** Waiting shows the shape of the page, and a problem says what to do. */
export const DayWaiting = () => <div role="status" className="space-y-4"><span className="sr-only">Opening your work</span><div className="h-52 animate-pulse rounded-3xl bg-muted motion-reduce:animate-none" /><div className="h-24 animate-pulse rounded-3xl bg-muted motion-reduce:animate-none" /></div>;
export const DayProblem = ({ retry }: { retry: () => void }) => <div role="alert" className={`${CARD} space-y-3`}><h2 className="text-xl font-bold">Your work did not open</h2><p>Check your internet, then try again. Nothing you did is lost.</p><button type="button" onClick={retry} className={MAIN}>Try again</button></div>;
export const DayPartly = ({ retry }: { retry: () => void }) => <p role="status" className="rounded-2xl border border-amber-500/60 bg-amber-500/10 px-4 py-2">Some parts did not open. <button type="button" onClick={retry} className="min-h-11 font-bold text-primary">Try again</button></p>;
