'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { Idea } from '@/data/lab-examples';
import type { Task } from './Workspace';

const TICK = <svg viewBox="0 0 20 20" aria-hidden className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M4 10.5l4 4 8-9" /></svg>;

/** The steps of an idea. Each one ticks itself when it is in the learner's work. */
function Steps({ idea, done }: { idea: Idea; done: boolean[] }) {
  const [shown, setShown] = useState<number | null>(null);
  const next = done.indexOf(false);
  return (
    <>
      <ol className="space-y-1.5">
        {idea.steps.map((step, i) => (
          <li key={step.say} aria-current={i === next ? 'step' : undefined} className={`rounded-xl border p-2.5 ${i === next ? 'border-primary bg-primary/5' : 'border-transparent'}`}>
            <div className="flex gap-2.5">
              <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-sm font-bold ${done[i] ? 'bg-emerald-700 text-white' : i === next ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'}`}>{done[i] ? <>{TICK}<span className="sr-only">Done</span></> : i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className={`break-words text-sm ${i === next ? 'font-semibold' : done[i] ? 'text-muted-foreground' : ''}`}>{step.say}</p>
                {!done[i] && <button type="button" aria-expanded={shown === i} onClick={() => setShown(shown === i ? null : i)} className="min-h-11 text-sm font-semibold text-primary">{shown === i ? 'Hide it' : 'Show me'}</button>}
                {shown === i && !done[i] && <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg bg-slate-950 px-3 py-2 font-mono text-[13px] leading-6 text-slate-100">{step.show}</pre>}
              </div>
            </div>
          </li>
        ))}
      </ol>
      {next < 0 && <p role="status" className="rounded-xl bg-emerald-500/15 px-3 py-2.5 text-sm font-bold">You did every step. Now make it your own.</p>}
      {idea.more.length > 0 && <div className="space-y-1 px-1 text-sm"><p className="font-bold">{next < 0 ? 'Try one of these' : 'When you finish'}</p><ul className="list-disc space-y-1 pl-5">{idea.more.map((words) => <li key={words}>{words}</li>)}</ul></div>}
    </>
  );
}

/**
 * What to do, always in the open: the home practice, or the steps of the idea being made. It stands
 * beside the work on a wide screen. On a phone the next step stays in one line above the work, and
 * a press opens the rest.
 */
export function Guide({ task, idea, ideas, code, onIdea }: { task: Task | null; idea: Idea | null; ideas: Idea[]; code: string; onIdea: (idea: Idea) => void }) {
  const [open, setOpen] = useState(false);
  const [away, setAway] = useState(false);
  const done = useMemo(() => idea?.steps.map((step) => step.done.test(code)) ?? [], [idea, code]);
  const next = done.indexOf(false), marked = task?.work?.status === 'graded', said = task ? [task.description, task.instructions].filter(Boolean) as string[] : [];
  const line = task ? said[0]?.replace(/\s+/g, ' ') || task.title : idea ? (next < 0 ? 'You did every step. Now make it your own.' : idea.steps[next].say) : 'Pick something to make, or build your own.';
  const label = task ? (marked ? 'Marked' : 'Home practice') : idea ? (next < 0 ? 'Done' : `Step ${next + 1} of ${idea.steps.length}`) : 'Ideas';
  const body = (
    <div className="space-y-3">
      {task && (
        <div className="space-y-2 text-sm">
          {marked && <p className="rounded-xl bg-emerald-500/15 px-3 py-2 font-bold">{task.work?.grade ?? 0} out of {task.max_points || 100}</p>}
          {task.work?.feedback && <p className="rounded-xl bg-amber-500/15 px-3 py-2"><strong>Your teacher says:</strong> {task.work.feedback}</p>}
          <p className="break-words text-base font-bold">{task.title}</p>
          {said.map((words) => <p key={words} className="whitespace-pre-wrap break-words">{words}</p>)}
          <Link href={`/dashboard/assignments/${task.id}`} className="inline-flex min-h-11 items-center font-semibold text-primary">Open the full page</Link>
        </div>
      )}
      {!task && idea && <Steps key={idea.name} idea={idea} done={done} />}
      {!task && !idea && <ul className="space-y-1.5">{ideas.map((one) => <li key={one.name}><button type="button" onClick={() => { onIdea(one); setOpen(false); }} className="min-h-11 w-full rounded-xl border border-border bg-card px-3 py-2 text-left hover:border-primary"><span className="block text-sm font-bold">{one.name}</span><span className="block text-sm text-muted-foreground">{one.desc}</span></button></li>)}</ul>}
    </div>
  );
  return (
    <>
      <section aria-label="What to do" className="shrink-0 border-b border-border bg-amber-500/10 xl:hidden">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-12 w-full items-center gap-2.5 px-3 py-1.5 text-left">
          <span className={`shrink-0 rounded-lg px-2 py-1 text-xs font-bold ${next < 0 && idea ? 'bg-emerald-700 text-white' : 'bg-primary text-primary-foreground'}`}>{label}</span>
          <span className={`min-w-0 flex-1 text-sm font-semibold ${open ? '' : 'line-clamp-2'}`}>{open ? 'What to do' : line}</span>
          <svg viewBox="0 0 20 20" aria-hidden className={`h-5 w-5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M5 8l5 5 5-5" /></svg>
        </button>
        {open && <div className="max-h-[45dvh] overflow-y-auto overscroll-contain border-t border-border bg-background p-3">{body}</div>}
      </section>
      {away ? <button type="button" onClick={() => setAway(false)} className="hidden w-11 shrink-0 border-r border-border bg-amber-500/10 text-sm font-bold [writing-mode:vertical-rl] xl:block">What to do</button> : (
        <aside aria-label="What to do" className="hidden w-72 shrink-0 flex-col border-r border-border bg-background xl:flex">
          <div className="flex items-center justify-between border-b border-border bg-amber-500/10 px-3"><h2 className="text-sm font-bold">{task || idea ? 'What to do' : 'Pick something to make'}</h2><button type="button" onClick={() => setAway(true)} className="min-h-11 px-1 text-sm font-semibold text-primary">Hide</button></div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">{body}</div>
        </aside>
      )}
    </>
  );
}
