'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { ScoresByTerm } from '@/components/analytics/ScoresByTerm';
import type { LearningInsights } from '@/lib/analytics/learning-insights';

/** What learners found hard, from the tests they really wrote. */
export default function LearningInsightsPanel() {
  const { profile } = useAuth();
  const [data, setData] = useState<LearningInsights | null>(null);
  const [problem, setProblem] = useState('');
  const isSchool = profile?.role === 'school';

  const load = useCallback(async (termId?: string) => {
    setProblem('');
    try {
      const res = await fetch(`/api/analytics/learning${termId ? `?term_id=${encodeURIComponent(termId)}` : ''}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setData(json.data);
    } catch (error) {
      setProblem(error instanceof Error && error.message ? error.message : 'The records could not be read just now.');
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- first load
  useEffect(() => { void load(); }, [load]);

  if (problem) return <p role="alert" className="p-5 text-sm font-medium text-rose-700 dark:text-rose-300">{problem} <button type="button" onClick={() => void load(data?.termId ?? undefined)} className="min-h-11 font-bold underline underline-offset-2">Try again</button></p>;
  if (!data) return <div aria-busy="true" className="space-y-3 p-4">{[1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-muted" />)}</div>;

  return (
    <div className="space-y-5 p-4 sm:p-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-foreground">What learners found hard</h2>
          <p className="text-sm text-muted-foreground">From the tests they wrote. The lowest scores come first.</p>
        </div>
        {data.terms.length > 1 && (
          <select aria-label="Term" value={data.termId ?? ''} onChange={(e) => void load(e.target.value)} className="min-h-11 rounded-xl border border-border bg-card px-3 text-base text-foreground sm:text-sm">
            {data.terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        )}
      </header>

      {data.exams.length === 0 && (
        <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
          No learner has written a test yet. When they do, the questions they missed will show here.
        </p>
      )}

      <ul className="grid gap-4 lg:grid-cols-2">
        {data.exams.map((exam) => (
          <li key={exam.id} className="rounded-2xl border border-border bg-card p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="break-words text-base font-bold text-foreground">{exam.title}</h3>
                <p className="text-sm text-muted-foreground">{[exam.className, !isSchool && exam.schoolName].filter(Boolean).join(', ') || 'No class'}</p>
              </div>
              {exam.average != null && <p className="shrink-0 text-right"><span className="block text-2xl font-bold tabular-nums text-foreground">{exam.average}%</span><span className="text-sm text-muted-foreground">average</span></p>}
            </div>
            <p className="mt-2 text-sm text-foreground">
              {exam.wrote} wrote it.{exam.finished > 0 && ` ${exam.passed} of ${exam.finished} passed.`}
              {exam.toMark > 0 && <span className="font-semibold text-amber-700 dark:text-amber-400"> {exam.toMark} {exam.toMark === 1 ? 'is' : 'are'} not fully marked yet.</span>}
            </p>
            {!isSchool && exam.doubtful > 0 && (
              <p className="mt-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-foreground">
                {exam.doubtful} {exam.doubtful === 1 ? 'question needs' : 'questions need'} a check. The saved answer may be wrong, so scores may go up.
              </p>
            )}
            {exam.missed === null ? (
              <p className="mt-3 text-sm text-muted-foreground">The questions show here when the test is closed.</p>
            ) : exam.missed.length > 0 && (
              <>
                <h4 className="mt-3 text-sm font-bold text-foreground">Teach these again</h4>
                <ol className="mt-1 divide-y divide-border">
                  {exam.missed.map((q, i) => (
                    <li key={i} className="flex items-start justify-between gap-3 py-2 text-sm">
                      <span className="line-clamp-2 min-w-0 break-words text-foreground">{q.text}</span>
                      <span className="shrink-0 font-semibold tabular-nums text-rose-700 dark:text-rose-400">{q.missed} of {q.of} missed it</span>
                    </li>
                  ))}
                </ol>
              </>
            )}
            <Link href={`/dashboard/cbt/${exam.id}`} className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-primary underline underline-offset-2">Open the test</Link>
          </li>
        ))}
      </ul>

      <ScoresByTerm title="Average score by term" note="From published results." rows={data.averages} />
    </div>
  );
}
