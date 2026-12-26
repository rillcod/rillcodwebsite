'use client';

import type { SchemeWeek, TermScheme } from '@/lib/academic/term-scheme';
import { lessonGuide } from '@/lib/workbook/lesson-guide';

const CODE = 'mt-1.5 overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-muted px-3 py-2 font-mono text-[13px] leading-6';

/** How to teach one lesson, step by step with the answers. The learner's book page has the same steps. */
export function LessonGuide({ week, scheme, open = false }: {
  week: SchemeWeek; scheme: Partial<Pick<TermScheme, 'className' | 'courseTitle' | 'weeks' | 'carriedIn'>>; open?: boolean;
}) {
  if (week.kind !== 'lesson') return null;
  const guide = lessonGuide(week, scheme);
  return (
    <details open={open} className="mt-1 text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-primary">How to teach this lesson</summary>
      <div className="space-y-4 pb-3 leading-6">
        <div>
          <p className="break-words"><strong>At the end each learner has:</strong> {guide.end}</p>
          {guide.why && <p className="break-words"><strong>Why it matters:</strong> {guide.why}</p>}
          {guide.use && <p className="break-words"><strong>For the term project{guide.project ? `, ${guide.project}` : ''}:</strong> {guide.use}.</p>}
        </div>
        <ol className="space-y-3">
          {guide.steps.map((step) => (
            <li key={step.title} className="border-l-2 border-border pl-3">
              <p className="font-bold">{step.title} <span className="font-normal text-muted-foreground">{step.minutes} minutes</span></p>
              <p className="break-words">{step.words}</p>
              {step.code && <pre className={CODE}>{step.code}</pre>}
              {step.shows && <p className="mt-1 whitespace-pre-line break-words"><strong>{step.code ? 'It shows:' : 'Example:'}</strong> {step.shows}</p>}
              {step.answer && <p className="break-words"><strong>Answer:</strong> {step.answer}</p>}
              {step.lines && (
                <dl className="mt-1.5 divide-y divide-border">
                  {step.lines.map(([left, right], at) => <div key={at} className="grid gap-x-4 py-1 sm:grid-cols-2"><dt className={step.code ? 'break-words font-mono text-[13px]' : 'break-words'}>{left}</dt><dd className="break-words text-muted-foreground">{right}</dd></div>)}
                </dl>
              )}
            </li>
          ))}
        </ol>
        <p className="break-words"><strong>Level 1, with help:</strong> {guide.one}</p>
        <p className="break-words"><strong>Level 2, alone:</strong> {guide.two}</p>
        {guide.stuck && <p className="break-words"><strong>If they are stuck:</strong> {guide.stuck}</p>}
      </div>
    </details>
  );
}
