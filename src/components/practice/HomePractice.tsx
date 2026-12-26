'use client';

import { useCallback, useEffect, useState } from 'react';
import { startWith } from '@/lib/practice/steps';

type Result = { student_id: string; stars: number; source: string };
type Standing = { student_id: string; can: string; next: 1 | 2 | 3 | 4; level: 1 | 2 };
type Practice = { path: string | null; results: Result[]; standing: Standing[] };

/** The class's link for one week, and who has done it. Only for the class teacher. */
export function usePractice(planId: string | null | undefined, week: number | null | undefined) {
  const key = planId && week ? `plan=${planId}&week=${week}` : '';
  const [state, setState] = useState<{ key: string; data: Practice | null } | null>(null);
  const load = useCallback(async () => {
    if (!key) return;
    try {
      const res = await fetch(`/api/practice?${key}`, { cache: 'no-store' });
      const json = await res.json();
      setState({ key, data: res.ok ? json.data : null });
    } catch {
      setState({ key, data: null });
    }
  }, [key]);
  useEffect(() => { void load(); }, [load]);
  const mine = state?.key === key ? state : null;
  return {
    link: mine?.data?.path ? `${window.location.origin}${mine.data.path}` : null,
    results: mine?.data?.results ?? [], standing: mine?.data?.standing ?? [], loading: !!key && !mine, failed: !!mine && !mine.data, reload: load,
  };
}

/** Last lesson's practice. Phone practice ticks itself; a tap records work seen in an exercise book. */
export function CheckPractice({ planId, week, topic, learners }: {
  planId: string; week: number; topic: string; learners: ReadonlyArray<{ id: string; full_name?: string | null }>;
}) {
  const { results, standing, loading, failed, reload } = usePractice(planId, week);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  if (loading || failed || !learners.length) return null;
  const done = new Map(results.map((row) => [row.student_id, row]));
  const at = new Map(standing.filter((row) => learners.some((item) => item.id === row.student_id)).map((row) => [row.student_id, row]));
  const ready = learners.filter((item) => at.get(item.id)?.level === 2);
  const start = startWith([...at.values()].map((row) => row.next));
  // Most of the class got fewer than three of five right: the topic itself needs another look.
  const played = results.filter((row) => row.source === 'online');
  const hard = played.length >= 3 && played.filter((row) => row.stars < 3).length * 2 > played.length;
  const tap = async (student: string) => {
    setBusy(student);
    setProblem('');
    try {
      const res = await fetch('/api/practice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan: planId, week, student, done: !done.has(student) }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'That could not be saved.');
      await reload();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Check your internet and try again.');
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="space-y-3">
    {hard && <p className="break-words rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 leading-6"><strong>Teach this again first:</strong> {topic}. Most of the class found it hard at home.</p>}
    {start && (
      <div className="space-y-1 rounded-xl bg-muted p-4 leading-6">
        <p><strong>Start with this:</strong> {start}</p>
        <p className="break-words"><strong>Level 2, the harder task:</strong> {ready.length ? ready.map((item) => item.full_name || 'Learner').join(', ') : 'nobody yet'}. Everyone else stays with Level 1. This comes from home practice. You know them best, so you decide.</p>
      </div>
    )}
    <details className="rounded-xl border border-border p-4">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Home practice from last lesson: {learners.filter((item) => done.has(item.id)).length} of {learners.length} done</summary>
      <p className="break-words text-muted-foreground">{topic}. Phone practice shows stars by itself. Tap a name if the work is in an exercise book.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {learners.map((item) => {
          const row = done.get(item.id), game = row?.source === 'online';
          return (
            <button key={item.id} type="button" aria-pressed={!!row} disabled={busy === item.id || game} onClick={() => void tap(item.id)}
              className={`inline-flex min-h-11 touch-manipulation items-center rounded-xl border px-4 text-sm font-semibold ${row ? 'border-emerald-500 bg-emerald-500/15' : 'border-border bg-card'}`}>
              {item.full_name || 'Learner'}{game ? ` ★${row.stars}` : row ? ' ✓' : ''}{at.has(item.id) && <span className="ml-1 font-normal">· {at.get(item.id)!.can}</span>}
            </button>
          );
        })}
      </div>
      {problem && <p role="alert" className="mt-2 font-semibold text-rose-700 dark:text-rose-300">{problem}</p>}
    </details>
    </div>
  );
}
