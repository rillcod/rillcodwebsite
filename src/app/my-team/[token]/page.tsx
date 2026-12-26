import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isFilmKey, isSiteKey, sitePath } from '@/lib/lab/site';
import { classLink, readTeamLink } from '@/lib/practice/link';
import { createAdminClient } from '@/lib/supabase/admin';
import { catchingUp, classLessons, stillHere } from '@/lib/teams/term-teams';
import { nextGuide, nextStep, readProgress, shortName, TEAM_KINDS, teamRoles } from '@/lib/teams/teams';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'My team', description: 'Our roles this week and what we do next.', robots: { index: false, follow: false } };

/** What a team sees on any phone, with no password. The teacher ticks the steps. */
export default async function TeamPage({ params }: { params: Promise<{ token: string }> }) {
  const id = readTeamLink((await params).token);
  if (!id) notFound();
  const db = createAdminClient() as any;
  const { data: team, error } = await db.from('project_groups').select('id, name, class_id, term_id, school_name, progress, project_group_members(student_id, joined_at, portal_users!project_group_members_student_id_fkey(full_name, is_active, is_deleted))').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!team) notFound();
  const members = (team.project_group_members ?? []).filter(stillHere).sort((a: any, b: any) => a.joined_at.localeCompare(b.joined_at) || a.student_id.localeCompare(b.student_id));
  const [others, sites, lessons, away] = await Promise.all([
    team.class_id && team.term_id ? db.from('project_groups').select('id, name, progress').eq('class_id', team.class_id).eq('term_id', team.term_id).order('name') : { data: [] },
    members.length ? db.from('showcase_items').select('id, title, file_url').in('student_id', members.map((one: any) => one.student_id)).eq('is_published', true).not('file_url', 'is', null) : { data: [] },
    // The team page still opens if the scheme cannot be read.
    team.class_id && team.term_id ? classLessons(db, team.class_id, team.term_id).catch(() => null) : null,
    catchingUp(db, members.map((one: any) => one.student_id)).catch(() => new Set<string>()),
  ]);
  const progress = readProgress(team.progress);
  const { steps } = TEAM_KINDS[progress.kind];
  const roles = teamRoles(progress.kind, members.map((one: any) => ({ away: away.has(one.student_id) })), new Date());
  const next = nextStep(progress);
  const guide = nextGuide(progress);
  const online = (sites.data ?? []).filter((site: { file_url: string }) => isSiteKey(site.file_url) || isFilmKey(site.file_url));

  return (
    <main className="min-h-dvh bg-background px-4 py-8 text-foreground">
      <div className="mx-auto max-w-lg space-y-8">
        <header><p className="text-sm text-muted-foreground">{team.school_name}</p><h1 className="break-words text-3xl font-bold">{team.name}</h1></header>
        <section className="rounded-2xl bg-primary p-5 text-primary-foreground">
          <h2 className="text-sm font-semibold">{next ? 'What we do next' : 'All steps finished'}</h2>
          <p className="mt-1 text-2xl font-bold">{next ?? 'Get ready to show your work!'}</p>
        </section>
        {lessons?.next && (
          <section>
            <h2 className="text-lg font-bold">Next lesson in class</h2>
            <p>Week {lessons.next.week}: {lessons.next.topic}</p>
            <a href={`/practice/${classLink(lessons.planId, lessons.next.week)}`} className="inline-flex min-h-11 items-center font-semibold text-primary">Do the home practice</a>
          </section>
        )}
        {guide && (
          <section className="space-y-3">
            <p><strong>Use:</strong> {guide.use}</p>
            <ol className="list-decimal space-y-2 pl-6">{guide.how.map((line) => <li key={line}>{line}</li>)}</ol>
            <p><strong>It is finished when:</strong> {guide.ready}</p>
            {guide.open && <a href={guide.open} className="inline-flex min-h-11 items-center font-semibold text-primary">Open the Playground (sign in needed)</a>}
          </section>
        )}
        <section>
          <h2 className="mb-3 text-lg font-bold">Our roles this week</h2>
          <ul className="divide-y divide-border">{members.map((one: any, i: number) => <li key={one.student_id} className="flex justify-between gap-4 py-3"><span className="min-w-0 break-words">{shortName(one.portal_users?.full_name)}{one.student_id === progress.leader && ' · Leader'}</span><strong className="max-w-[60%] shrink-0 text-right">{roles[i]}</strong></li>)}</ul>
          <p className="mt-2 text-sm text-muted-foreground">Roles change every week, so everyone tries everything.</p>
        </section>
        <section>
          <h2 className="mb-3 text-lg font-bold">Our steps</h2>
          <ol className="space-y-2">{steps.map(([key, label]) => { const done = progress.done.includes(key); return <li key={key} className="flex items-center gap-3"><span aria-hidden="true" className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold ${done ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>{done ? '✓' : ''}</span><span className={done ? 'text-muted-foreground' : 'font-medium'}>{label}{done && <span className="sr-only"> (done)</span>}{!done && lessons?.stepWeek[key] && <span className="font-normal text-muted-foreground"> · week {lessons.stepWeek[key]}</span>}</span></li>; })}</ol>
        </section>
        {online.length > 0 && <section><h2 className="mb-2 text-lg font-bold">Our work online</h2>{online.map((site: { id: string; title: string; file_url: string }) => <a key={site.id} href={isFilmKey(site.file_url) ? site.file_url : sitePath(site.id)} className="flex min-h-11 items-center font-semibold text-primary">{site.title}</a>)}</section>}
        {(others.data ?? []).length > 1 && (
          <section>
            <h2 className="mb-3 text-lg font-bold">All our teams</h2>
            <ul className="space-y-3">{(others.data as Array<{ id: string; name: string; progress: unknown }>).map((other) => { const p = readProgress(other.progress); const total = TEAM_KINDS[p.kind].steps.length; return <li key={other.id}><div className="flex justify-between gap-3 text-sm"><span className={other.id === team.id ? 'font-bold' : ''}>{other.name}</span><span className="text-muted-foreground">{p.done.length} of {total} steps</span></div><div aria-hidden="true" className="mt-1 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${(p.done.length / total) * 100}%` }} /></div></li>; })}</ul>
          </section>
        )}
      </div>
    </main>
  );
}
