'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { SiteSwitch } from '@/components/lab/SiteSwitch';
import { languageName } from '@/lib/lab/work';
import { learnerSubmissionState } from '@/lib/assignments/learner-state';
import { createClient } from '@/lib/supabase/client';

export type MyTeam = { id: string; name: string; className: string | null; path: string; done: number; steps: number; next: string | null; role: string | null; with: string[] };
type Weekly = { id: string; title: string; due: string | null; state: 'todo' | 'back' | 'sent' | 'marked'; mark: string | null; feedback: string | null };
type Own = { id: string; title: string; about: string; code: boolean };
const SAYS: Record<Weekly['state'], [string, string, string]> = {
  todo: ['To do', 'Start', 'border-amber-500 bg-amber-500/10'], back: ['Your teacher asked for a change', 'Make it better', 'border-amber-500 bg-amber-500/10'],
  sent: ['Handed in. Your teacher will read it', 'See it', 'border-sky-500 bg-sky-500/10'], marked: ['Marked', 'See what your teacher said', 'border-emerald-600 bg-emerald-500/10'],
};
const CARD = 'rounded-3xl border border-border bg-card p-5';
const MAIN = 'inline-flex min-h-12 w-full items-center justify-center rounded-2xl bg-primary px-5 text-base font-bold text-primary-foreground sm:w-auto';

export function TeamCard({ team }: { team: MyTeam }) {
  return (
    <article className="kid-pop space-y-3 rounded-3xl border-2 border-primary bg-card p-5">
      <div><h3 className="text-xl font-bold">{team.name}</h3>{team.with.length > 0 && <p className="text-muted-foreground">You, {team.with.slice(0, 5).join(', ')}</p>}</div>
      <ol aria-label={`${team.done} of ${team.steps} steps finished`} className="flex gap-1.5">{Array.from({ length: team.steps }, (_, i) => <li key={i} className={`h-3 flex-1 rounded-full ${i < team.done ? 'bg-emerald-600' : i === team.done ? 'kid-glow bg-amber-500' : 'bg-muted'}`} />)}</ol>
      {team.next ? <p className="text-lg"><strong>Now:</strong> {team.next}{team.role && <span className="block text-base text-muted-foreground">This week you are the {team.role.toLowerCase()}.</span>}</p> : <p className="text-lg font-bold">Your team finished every step!</p>}
      <a href={team.path} className={MAIN}>{team.next ? 'Work with my team' : 'See our work'}</a>
    </article>
  );
}

/** One learner's projects on one page: the team, the class projects, and what they made. */
export function MyProjects({ id }: { id: string }) {
  const [teams, setTeams] = useState<MyTeam[]>([]);
  const [weekly, setWeekly] = useState<Weekly[]>([]);
  const [own, setOwn] = useState<Own[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'problem'>('loading');

  const load = useCallback(async () => {
    setState('loading');
    try {
      const db = createClient() as any;
      const get = async (url: string) => { const res = await fetch(url, { cache: 'no-store' }); if (!res.ok) throw new Error(url); return res.json(); };
      const [groups, set, code, folio] = await Promise.all([
        get('/api/project-groups'), get('/api/assignments'),
        db.from('lab_projects').select('id, title, language').eq('user_id', id).order('updated_at', { ascending: false }),
        db.from('portfolio_projects').select('id, title, category').eq('user_id', id).order('updated_at', { ascending: false }),
      ]);
      if (code.error ?? folio.error) throw code.error ?? folio.error;
      setTeams(groups.groups ?? []);
      setWeekly((set.data ?? []).filter((one: any) => one.assignment_type === 'project' && one.is_active !== false).map((one: any): Weekly => {
        const mine = (one.assignment_submissions ?? []).find((row: any) => row.portal_user_id === id);
        const at = learnerSubmissionState(mine?.status);
        return {
          id: one.id, title: one.title, due: one.due_date, feedback: mine?.feedback ?? null, mark: mine?.grade != null ? `${mine.grade} out of ${one.max_points || 100}` : null,
          state: mine?.status === 'returned_for_revision' ? 'back' : at === 'review' ? 'sent' : at === 'complete' ? 'marked' : 'todo',
        };
      }).sort((a: Weekly, b: Weekly) => Object.keys(SAYS).indexOf(a.state) - Object.keys(SAYS).indexOf(b.state)));
      setOwn([...(code.data ?? []).map((one: any) => ({ id: one.id, title: one.title ?? 'My code', about: one.language ?? '', code: true })), ...(folio.data ?? []).map((one: any) => ({ id: one.id, title: one.title ?? 'My work', about: one.category ?? '', code: false }))]);
      setState('ready');
    } catch { setState('problem'); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  if (state === 'loading') return <p role="status" className="py-16 text-center text-lg text-muted-foreground">Finding your projects…</p>;
  if (state === 'problem') return <p role="alert" className="py-16 text-center text-lg">Your projects did not open. <button type="button" onClick={() => void load()} className="min-h-11 font-bold text-primary">Try again</button></p>;
  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-bold">My projects</h1>
      <section className="space-y-3">
        <h2 className="text-xl font-bold">My team</h2>
        {teams.length ? teams.map((team) => <TeamCard key={team.id} team={team} />) : <p className={`${CARD} text-muted-foreground`}>You get a team when the term starts.</p>}
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Projects from my teacher</h2>
        {!weekly.length && <p className={`${CARD} text-muted-foreground`}>No project right now. It shows here after your lesson.</p>}
        {weekly.map((one) => {
          const [says, act, look] = SAYS[one.state];
          return (
            <article key={one.id} className={`space-y-2 rounded-3xl border-2 p-5 ${look}`}>
              <h3 className="break-words text-lg font-bold">{one.title}</h3>
              <p>{one.mark ? `You got ${one.mark}` : says}{one.state === 'todo' && one.due ? `. Hand it in by ${new Date(one.due).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}` : ''}</p>
              {one.feedback && <p className="rounded-xl bg-card p-3"><strong>Your teacher says:</strong> {one.feedback}</p>}
              <Link href={`/dashboard/projects/${one.id}`} className={MAIN}>{act}</Link>
            </article>
          );
        })}
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Things I made</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {own.map((one) => <li key={one.id} className={CARD}><p className="break-words font-bold">{one.title}</p><p className="text-sm text-muted-foreground">{one.code ? languageName(one.about) : one.about}</p>{one.code && <Link href={`/dashboard/playground?project=${one.id}`} className="inline-flex min-h-11 items-center font-semibold text-primary">Go on with it</Link>}{one.code && one.about.toLowerCase() === 'html' && <SiteSwitch projectId={one.id} />}</li>)}
        </ul>
        <div className="flex flex-col gap-2 sm:flex-row"><Link href="/dashboard/playground" className={MAIN}>Make something new</Link><Link href="/dashboard/portfolio" className="inline-flex min-h-12 items-center justify-center rounded-2xl border border-border bg-card px-5 text-base font-bold">My portfolio</Link></div>
      </section>
    </div>
  );
}
