'use client';

import { useEffect, useMemo, useState } from 'react';
import AIMarkdown from '@/components/ai/AIMarkdown';
import { Part } from '@/components/lessons/LessonParts';
import { projectParts } from '@/lib/learning/project-steps';
import { CheckIcon } from '@/lib/icons';

const words = (text: string) => <AIMarkdown content={text} className="text-[15px] text-foreground" />;

/** What to do in a project. A learner ticks each step, and the ticks are still there next time on the same device. */
export default function ActivityInstructions({ instructions, id, studentMode }: { instructions: string; id: string; studentMode?: boolean }) {
  const parts = useMemo(() => projectParts(instructions), [instructions]);
  const steps = parts.filter((part) => part.kind === 'step');
  const key = `project-steps:${id}`;
  const [done, setDone] = useState<string[]>([]);
  useEffect(() => {
    try { setDone(JSON.parse(localStorage.getItem(key) || '[]')); } catch { setDone([]); }
  }, [key]);
  const tick = (title: string) => setDone((had) => {
    const next = had.includes(title) ? had.filter((one) => one !== title) : [...had, title];
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Private browsing: the ticks last until the page closes. */ }
    return next;
  });
  const count = steps.filter((step) => done.includes(step.title)).length;

  return (
    <div className="space-y-4">
      {parts.filter((part) => part.kind === 'words').map((part, at) => <div key={at}>{words(part.text)}</div>)}
      {steps.length > 0 && (
        <ol className="space-y-3">
          {steps.map((step, at) => {
            const ticked = studentMode && done.includes(step.title);
            const mark = `grid h-11 w-11 shrink-0 place-items-center rounded-full text-base font-bold ${ticked ? 'bg-emerald-700 text-white' : 'bg-primary/15 text-primary'}`;
            return (
              <li key={at} className={`flex gap-3 rounded-2xl border p-4 ${ticked ? 'border-emerald-600/40 bg-emerald-500/5' : 'border-border bg-card'}`}>
                {studentMode
                  ? <button type="button" onClick={() => tick(step.title)} aria-pressed={ticked} aria-label={`Step ${at + 1} is done`} className={mark}>{ticked ? <CheckIcon className="h-5 w-5" /> : at + 1}</button>
                  : <span className={mark}>{at + 1}</span>}
                <div className="min-w-0 flex-1 break-words pt-2">
                  <div className="font-semibold">{words(step.title)}</div>
                  {step.text && <div className="mt-2">{words(step.text)}</div>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {studentMode && steps.length > 1 && <p role="status" className="text-[15px] font-semibold text-foreground">{count === steps.length ? 'Every step is done. Now hand it in.' : `${count} of ${steps.length} steps done`}</p>}
      {parts.filter((part) => part.kind === 'section').map((part, at) => <Part key={at} title={part.title}>{words(part.text)}</Part>)}
    </div>
  );
}
