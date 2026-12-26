'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { askTeams, sendTeams, teamsHref, type ClassTeamsData } from '@/components/teams/ClassTeams';
import { TEAM_KINDS } from '@/lib/teams/teams';

/** Asked where the lesson is recorded: which teams finished the step that goes with this week. */
export function TeamTicks({ classId, planId, week }: { classId: string; planId: string; week: number }) {
  const [data, setData] = useState<ClassTeamsData | null>(null);
  const [problem, setProblem] = useState(false);
  useEffect(() => {
    let here = true;
    setData(null);
    // The register does not depend on teams, so a class without them simply shows nothing.
    askTeams(`?class=${classId}`).then((found: ClassTeamsData) => { if (here) setData(found); }).catch(() => undefined);
    return () => { here = false; };
  }, [classId]);
  const lessons = data?.lessons;
  if (!data?.teams.length || lessons?.planId !== planId) return null;
  const due = (['film', 'project'] as const).flatMap((kind) => TEAM_KINDS[kind].steps
    .filter(([key]) => lessons.stepWeek[key] === week)
    .map(([key, label]) => ({ key, label, teams: data.teams.filter((team) => team.progress.kind === kind) })))
    .filter((step) => step.teams.length > 0);
  if (!due.length) return null;

  const tick = async (id: string, step: string, done: boolean) => {
    const show = (on: boolean) => setData((old) => old && { ...old, teams: old.teams.map((team) => (team.id !== id ? team : { ...team, progress: { ...team.progress, done: on ? [...team.progress.done, step] : team.progress.done.filter((key) => key !== step) } })) });
    show(done);
    setProblem(false);
    try { await sendTeams('PATCH', { team: id, step, done }); } catch { show(!done); setProblem(true); }
  };
  return (
    <div className="space-y-3 border-t border-border pt-3">
      {due.map((step) => (
        <fieldset key={step.key}>
          <legend className="mb-2 font-semibold">Which teams finished “{step.label}”?</legend>
          <div className="flex flex-wrap gap-2">
            {step.teams.map((team) => {
              const done = team.progress.done.includes(step.key);
              return <button key={team.id} type="button" aria-pressed={done} onClick={() => void tick(team.id, step.key, !done)} className={`min-h-11 rounded-xl border px-4 font-semibold ${done ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card'}`}>{done ? '✓ ' : ''}{team.name}</button>;
            })}
          </div>
        </fieldset>
      ))}
      {problem && <p role="alert" className="font-semibold">That was not saved. Check your internet and try again.</p>}
      <Link href={teamsHref(classId)} className="inline-flex min-h-11 items-center font-semibold text-primary">See the teams</Link>
    </div>
  );
}
