'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { HELP_ANSWERS, findAnswers, type HelpAnswer } from '@/lib/help/answers';

/** Ready answers as a short list. The best one stands open when somebody has asked something. */
export function AnswerList({ answers, openFirst, onOpenPage }: { answers: HelpAnswer[]; openFirst?: boolean; onOpenPage?: () => void }) {
  return (
    <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
      {answers.map((answer, at) => (
        <details key={answer.id} open={openFirst && at === 0 ? true : undefined}>
          <summary className="flex min-h-11 cursor-pointer items-center px-3 py-2.5 text-sm font-semibold text-foreground hover:bg-muted/40">{answer.ask}</summary>
          <div className="px-3 pb-3 text-sm leading-relaxed text-muted-foreground">
            <p>{answer.say}</p>
            {answer.link && <Link href={answer.link.href} onClick={onOpenPage} className="mt-2 inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground">{answer.link.label}</Link>}
          </div>
        </details>
      ))}
    </div>
  );
}

/**
 * Type what you need, read the answer at once. What was typed goes on to a person when the answer
 * is not there, so nobody writes it twice.
 */
export function HelpFinder({ askLabel, onAsk, onOpenPage, start = '' }: { askLabel: string; onAsk: (text: string) => void; onOpenPage?: () => void; start?: string }) {
  const [text, setText] = useState(start);
  const typed = text.trim();
  const found = useMemo(() => findAnswers(typed), [typed]);
  const common = useMemo(() => HELP_ANSWERS.filter((answer) => answer.common), []);
  const asking = typed.length >= 3;
  return (
    <div className="space-y-3">
      <label className="relative block">
        <span className="sr-only">What do you need help with?</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input type="search" value={text} maxLength={300} onChange={(event) => setText(event.target.value)} placeholder="Type what you need help with"
          className="min-h-12 w-full rounded-xl border border-border bg-background pl-10 pr-3 text-base text-foreground outline-none placeholder:text-muted-foreground focus:border-primary" />
      </label>
      <div aria-live="polite">
        {asking && !found.length
          ? <p className="text-sm text-muted-foreground">We have no ready answer for that. Send it to us and a person will answer.</p>
          : <AnswerList key={asking ? found[0].id : 'common'} answers={asking ? found : common} openFirst={asking} onOpenPage={onOpenPage} />}
      </div>
      <button type="button" onClick={() => onAsk(typed)} className="min-h-11 w-full rounded-xl border border-border bg-background px-4 text-sm font-bold text-foreground hover:bg-muted">{askLabel}</button>
    </div>
  );
}
