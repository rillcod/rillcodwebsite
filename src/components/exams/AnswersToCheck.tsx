'use client';

import Link from 'next/link';
import { useState } from 'react';

export type ExamToCheck = { id: string; title: string; where: string; doubts: number };
type Done = { fixed: number; learners: number; left: number; worked: boolean };
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** The one place for answers that look wrong, whichever exam they are in. */
export function AnswersToCheck({ exams, taken, onDone }: { exams: ExamToCheck[]; /** Every exam learners have written. */ taken: string[]; onDone: () => void }) {
  const [at, setAt] = useState<number | null>(null);
  const [said, setSaid] = useState<{ bad: boolean; text: string } | null>(null);
  if (!taken.length) return null;
  const doubts = exams.reduce((n, exam) => n + exam.doubts, 0);

  const checkAll = async () => {
    setSaid(null);
    const sum = { fixed: 0, learners: 0, left: 0, missed: 0 };
    let reason = '';
    for (const [i, id] of taken.entries()) {
      setAt(i + 1);
      try {
        const res = await fetch(`/api/cbt/exams/${id}/check-answers`, { method: 'POST' });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error);
        const one = json.data as Done;
        sum.fixed += one.fixed; sum.learners += one.learners; sum.left += one.left;
        if (!one.worked) sum.missed += 1;
      } catch (cause) { sum.missed += 1; reason ||= cause instanceof Error ? cause.message : ''; }
    }
    setAt(null);
    setSaid({
      bad: sum.missed > 0,
      text: [
        sum.fixed ? `${many(sum.fixed, 'question')} put right by itself, and ${many(sum.learners, 'mark')} changed.` : 'Nothing was changed by itself.',
        sum.left ? `${many(sum.left, 'question')} still ${sum.left === 1 ? 'needs' : 'need'} you.` : 'No question needs you.',
        sum.missed ? `${many(sum.missed, 'exam')} could not be worked out now. Press the button again later.${reason ? ` (${reason})` : ''}` : '',
      ].filter(Boolean).join(' '),
    });
    onDone();
  };

  return (
    <section aria-label="Answers to check" className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 font-bold text-foreground"><span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${doubts ? 'bg-amber-500' : 'bg-emerald-600'}`} />{doubts ? `${many(doubts, 'answer')} to check in ${many(exams.length, 'exam')}` : 'No saved answer looks wrong'}</h2>
          <p className="mt-1 text-sm text-muted-foreground">The computer can work every answer out again. It corrects only what is certain, never lowers a mark, and leaves the rest for you.</p>
        </div>
        <button type="button" disabled={at !== null} onClick={() => void checkAll()} className="min-h-11 shrink-0 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-70">
          {at !== null ? `Checking exam ${at} of ${taken.length}…` : 'Check every answer again'}
        </button>
      </div>
      {said && <p role="status" className={`mt-3 rounded-xl border px-3 py-2 text-sm font-semibold ${said.bad ? 'border-border border-l-4 border-l-amber-500 bg-background text-foreground' : 'border-border border-l-4 border-l-emerald-600 bg-background text-foreground'}`}>{said.text}</p>}
      {exams.length > 0 && (
        <ul className="mt-3 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {exams.map((exam, i) => (
            <li key={exam.id}>
              <Link href={`/dashboard/cbt/${exam.id}?fix=1${exams.length > i + 1 ? `&then=${exams.slice(i + 1).map((next) => next.id).join(',')}` : ''}`} className="flex min-h-14 items-center justify-between gap-3 px-3 py-2 hover:bg-muted">
                <span className="min-w-0"><span className="block text-sm font-bold text-foreground">{exam.title}</span><span className="block text-xs text-muted-foreground">{exam.where}</span></span>
                <span className="inline-flex min-h-10 shrink-0 items-center rounded-xl border border-primary/40 px-4 text-sm font-bold text-primary">Check {exam.doubts}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
