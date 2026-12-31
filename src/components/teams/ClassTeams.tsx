'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { ClassProjects } from '@/lib/projects/class-projects';
import { joinNames } from '@/lib/attendance/behind';
import { buildClassTeachingHref, buildSchemeHref } from '@/lib/curriculum/href';
import { isChoosing, PickTeams } from '@/components/teams/PickTeams';
import { TalkDesk } from '@/components/teams/TalkDesk';
import { TeamIdeas } from '@/components/teams/TeamIdeas';
import { classNews } from '@/lib/teams/ideas';
import { answersFor, currentStep, hasBegun, helpedWith, isReady } from '@/lib/teams/team-work';
import { teamRoles, TEAM_KINDS, type TeamProgress } from '@/lib/teams/teams';

type Person = { id: string; name: string; grade: string | null; room: string | null; team: { id: string; name: string } | null };
type Team = { id: string; name: string; progress: TeamProgress; path: string; members: Array<{ id: string; name: string; grade: string | null; away: boolean }> };
const FIELD = 'min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground';
const LINK = 'inline-flex min-h-11 items-center text-sm font-semibold text-primary disabled:opacity-50';
const problemOf = (error: unknown) => (error instanceof Error && error.message ? error.message : 'Check your internet and try again.');
export type ClassTeamsData = { term: string; waiting: number; people: Array<{ id: string; name: string; grade: string | null; waiting: boolean }>; teams: Team[]; lessons: { planId: string; next: { week: number; topic: string } | null; stepWeek: Record<string, number>; due: string[] } | null };
export const teamsHref = (classId: string) => `/dashboard/projects?tab=groups&class=${classId}`;
async function ask(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: 'no-store', ...init });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error);
  return json.data;
}
const send = (method: string, body: unknown) => ask('/api/project-groups/teams', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const askTeams = (query: string) => ask(`/api/project-groups/teams${query}`);
export const sendTeams = send;

/** Find any learner in the school. A team can mix classes. */
function AddMember({ room, team, onPick }: { room: string; team: string; onPick: (person: Person) => void }) {
  const [words, setWords] = useState('');
  const [found, setFound] = useState<Person[] | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => {
    if (words.trim().length < 2) return;
    let here = true;
    const wait = setTimeout(() => { ask(`/api/project-groups/teams?class=${room}&find=${encodeURIComponent(words.trim())}`).then((list: Person[]) => { if (here) { setFound(list); setNote(''); } }).catch((error) => { if (here) setNote(problemOf(error)); }); }, 300);
    return () => { here = false; clearTimeout(wait); };
  }, [words, room]);
  const list = words.trim().length < 2 ? null : found?.filter((one) => one.team?.id !== team);
  return (
    <details>
      <summary className={`${LINK} cursor-pointer`}>Add a learner, from any class</summary>
      <input aria-label="Learner’s name" placeholder="Learner’s name" value={words} onChange={(event) => setWords(event.target.value)} className={FIELD} />
      {note && <p role="alert" className="text-sm">{note}</p>}
      {list && !list.length && <p className="py-2 text-sm text-muted-foreground">Nobody else in this school has that name.</p>}
      {list?.map((one) => <div key={one.id} className="flex items-center justify-between gap-3 text-sm"><About person={one} /><button type="button" onClick={() => { setWords(''); onPick(one); }} className={`${LINK} shrink-0`}>{one.team ? 'Move here' : 'Add'}</button></div>)}
    </details>
  );
}
const About = ({ person }: { person: Person }) => <span className="min-w-0 break-words">{person.name}<span className="block text-xs text-muted-foreground">{[person.grade, person.room, person.team && `now in ${person.team.name}`].filter(Boolean).join(' · ')}</span></span>;

type Glance = { projects?: ClassProjects; id: string; name: string; school: string; mine: boolean; learners: number; teams: number; percent: number; next: string | null; ready?: number; /** Reports the teams sent in the last seven days. */ reports?: number; behind?: number };
const MAIN = 'inline-flex min-h-12 touch-manipulation items-center justify-center rounded-xl bg-primary px-5 text-center text-[15px] font-semibold text-primary-foreground disabled:opacity-50';
const SIDE = 'inline-flex min-h-12 touch-manipulation items-center justify-center rounded-xl border border-border bg-background px-4 text-center text-[15px] font-semibold text-foreground disabled:opacity-50';
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const Bar = ({ percent, label }: { percent: number; label: string }) => <div role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${percent}%` }} /></div>;

/** The weekly projects of one class in words: what learners can see, what came in, and what opens next. */
function WeeklyProjects({ of, look, room }: { of: ClassProjects; look: boolean; room: string }) {
  if (!of.set) return <p className="text-sm text-muted-foreground">No weekly project is written for this class yet.</p>;
  return (
    <div className="space-y-1 text-sm">
      <p><b>{of.open} of {of.set}</b> weekly projects {of.open === 1 ? 'is' : 'are'} open to learners{of.open ? `. ${of.handedIn} handed in, ${of.marked} marked.` : '.'}</p>
      {of.next && <p className="break-words text-muted-foreground">Next: {of.next.title}. It opens when {of.next.week ? `the Week ${of.next.week} lesson` : 'its lesson'} is marked as taught.</p>}
      {!look && (of.toMark > 0 || of.next) && (
        <p className="flex flex-wrap gap-x-4">
          {of.toMark > 0 && <Link href={`/dashboard/grades?class_id=${room}`} className={LINK}>Mark {of.toMark} handed in</Link>}
          {of.next && <Link href={buildClassTeachingHref({ classId: room, week: of.next.week })} className={LINK}>Mark a lesson as taught</Link>}
        </p>
      )}
    </div>
  );
}

/** All the classes at a glance: the weekly projects, the teams, how far they are, and one tap to open them. */
function Classes({ rooms, onOpen, look }: { rooms: Glance[]; onOpen: (id: string) => void; /** A school owner looks only. */ look: boolean }) {
  const [words, setWords] = useState('');
  const shown = rooms.filter((one) => `${one.name} ${one.school}`.toLowerCase().includes(words.trim().toLowerCase()));
  return (
    <div className="space-y-3">
      <div><h2 className="text-xl font-bold">Classes</h2><p className="mt-1 text-[15px] text-muted-foreground">Each class has a small project every week, and teams that build one bigger project together through the term.</p></div>
      {rooms.length > 8 && <input aria-label="Find a class" placeholder="Find a class or school" value={words} onChange={(event) => setWords(event.target.value)} className={`${FIELD} lg:max-w-md`} />}
      {!shown.length && <p className="text-[15px] text-muted-foreground">{rooms.length ? 'No class has that name.' : 'No open class has learners yet. Teams show here when a class has learners.'}</p>}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((one) => (
          <li key={one.id} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
              <div><span className="block break-words text-[15px] font-bold">{one.name}</span><span className="block text-sm text-muted-foreground">{[one.school, plural(one.learners, 'learner')].filter(Boolean).join(' · ')}</span></div>
              {one.projects && <WeeklyProjects of={one.projects} look={look} room={one.id} />}
              <div className="mt-auto space-y-3 border-t border-border pt-3">
              {one.teams ? <span className="block w-full space-y-2"><Bar percent={one.percent} label={`Work done by ${one.name}`} /><span className="flex justify-between gap-3 text-sm"><span className="min-w-0 break-words">{one.next ? `Next: ${one.next}` : 'Ready to show'}</span><span className="shrink-0 font-semibold text-primary">{plural(one.teams, 'team')}</span></span>{(one.ready ?? 0) > 0 && <span className="block text-sm font-semibold text-emerald-800 dark:text-emerald-300">{plural(one.ready ?? 0, 'team')} waiting for {look ? 'the teacher' : 'you'} to look</span>}{(one.reports ?? 0) > 0 && <span className="block text-sm font-semibold">{plural(one.reports ?? 0, 'report')} from the teams this week</span>}</span>
                : <p className="text-sm text-muted-foreground">No teams yet.</p>}
              {!look && <button type="button" onClick={() => onOpen(one.id)} className={`${SIDE} w-full`}>{one.teams ? 'Open the teams' : one.learners > 1 ? 'Make the teams' : 'Open'}</button>}
              </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One class at a time: what comes next, one button for each team, and the link each team opens. */
export function ClassTeams({ look = false }: { look?: boolean } = {}) {
  const [rooms, setRooms] = useState<Glance[] | null>(null);
  const [room, setRoom] = useState('');
  const [data, setData] = useState<ClassTeamsData | null>(null);
  const [size, setSize] = useState(5);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [picking, setPicking] = useState(false);
  const [undo, setUndo] = useState<{ team: string; step: string } | null>(null);

  const glance = useCallback(async () => { try { setRooms(await ask('/api/project-groups/teams')); } catch (error) { setNote(problemOf(error)); } }, []);
  const load = useCallback(async (id: string) => {
    try { setData(await ask(`/api/project-groups/teams?class=${id}`)); } catch (error) { setNote(problemOf(error)); }
  }, []);
  // Opened from a scheme or a register: ?class=…
  useEffect(() => { void glance(); const asked = new URLSearchParams(window.location.search).get('class'); if (asked && !look) { setRoom(asked); void load(asked); } }, [load, glance, look]);
  const choose = (id: string) => {
    setRoom(id); setData(null); setNote(''); setPicking(false); setUndo(null);
    // The address follows, so Back, refresh and a shared link open the same class.
    const url = new URL(window.location.href);
    url.searchParams.set('tab', 'groups');
    if (id) url.searchParams.set('class', id); else url.searchParams.delete('class');
    window.history.replaceState(window.history.state, '', url);
    if (id) void load(id); else void glance();
  };
  const make = async (again = false) => {
    if (again && !window.confirm('Mix the teams that have not started? Teams that have written or finished something stay as they are.')) return;
    setBusy(true); setNote('');
    try { const { placed } = await send('POST', { class: room, size, again }); await load(room); setNote(`${plural(placed, 'learner')} placed. Now send each team its link.`); } catch (error) { setNote(problemOf(error)); } finally { setBusy(false); }
  };
  const tick = async (team: Team, step: string) => {
    const done = !team.progress.done.includes(step);
    const show = (on: boolean) => setData((old) => old && { ...old, teams: old.teams.map((one) => (one.id === team.id ? { ...one, progress: { ...one.progress, done: on ? [...one.progress.done, step] : one.progress.done.filter((key) => key !== step) } } : one)) });
    show(done); setNote(''); setUndo(done ? { team: team.id, step } : null);
    try { await send('PATCH', { team: team.id, step, done }); } catch (error) { show(!done); setUndo(null); setNote(problemOf(error)); }
  };
  const member = async (team: Team, learner: string, action: 'add' | 'remove') => {
    setBusy(true); setNote('');
    try { await send('PATCH', { team: team.id, learner, action }); await load(room); } catch (error) { setNote(problemOf(error)); } finally { setBusy(false); }
  };
  const ideas = async (team: Team, change: { remove: string } | { closed: boolean }) => {
    if ('remove' in change && !window.confirm('Remove this from the team page? It cannot be brought back.')) return;
    setBusy(true); setNote('');
    try { await send('PATCH', { team: team.id, ...change }); await load(room); } catch (error) { setNote(problemOf(error)); } finally { setBusy(false); }
  };
  const rename = async (team: Team, name: string) => {
    if (!name.trim() || name.trim() === team.name) return;
    try { await send('PATCH', { team: team.id, name }); await load(room); } catch (error) { setNote(problemOf(error)); }
  };
  const copy = async (team: Team) => {
    try { await navigator.clipboard.writeText(`${window.location.origin}${team.path}`); setNote(`Link for ${team.name} copied.`); } catch { setNote('Open the page and copy its address.'); }
  };
  const whatsapp = (words: string) => `https://wa.me/?text=${encodeURIComponent(words)}`;
  const linkOf = (team: Team) => `${team.name}: ${window.location.origin}${team.path}`;

  if (!room) return (
    <section aria-label="Class teams" className="space-y-4 border-b border-border px-4 py-5 sm:px-6 md:px-10">
      {rooms ? <Classes rooms={rooms} onOpen={choose} look={look} /> : !note && <p role="status" className="text-[15px] text-muted-foreground">Finding your classes…</p>}
      {note && <p role="alert" className="text-[15px] font-medium">{note} <button type="button" onClick={() => { setNote(''); void glance(); }} className={LINK}>Try again</button></p>}
    </section>
  );

  const choosing = !!data && (picking || isChoosing(data));
  const teams = data?.teams ?? [];
  const steps = teams.length ? TEAM_KINDS[teams[0].progress.kind].steps : [];
  const now = steps.find(([key]) => teams.some((team) => !team.progress.done.includes(key)));
  const through = now ? teams.filter((team) => team.progress.done.includes(now[0])).length : 0;
  const waiting = data && !choosing && data.waiting > 0;
  const name = rooms?.find((one) => one.id === room)?.name ?? 'This class';
  return (
    <section aria-label="Class teams" className="space-y-4 border-b border-border px-4 py-5 sm:px-6 md:px-10">
      <div>
        <button type="button" onClick={() => choose('')} className={LINK}>‹ All classes</button>
        <h2 className="break-words text-xl font-bold">{name}</h2>
        {data && <p className="text-sm text-muted-foreground">{[data.term, plural(data.people.length, 'learner'), teams.length ? plural(teams.length, 'team') : ''].filter(Boolean).join(' · ')}</p>}
      </div>
      {!data && !note && <p role="status" className="text-[15px] text-muted-foreground">Finding the teams…</p>}
      {data && choosing && <PickTeams room={room} data={data} reload={() => load(room)} onClose={() => setPicking(false)} />}
      {waiting && (
        <div className="space-y-3 rounded-2xl border-2 border-primary bg-card p-4 sm:p-5">
          <h3 className="text-lg font-bold">{teams.length ? `${plural(data.waiting, 'learner')} still ${data.waiting === 1 ? 'needs' : 'need'} a team` : 'Start the project teams'}</h3>
          <p className="text-[15px] text-muted-foreground">{teams.length ? 'They join the smallest teams. Nobody else moves.' : 'The system mixes older and younger learners, gives everyone a role and changes the roles each week.'}</p>
          {!teams.length && <fieldset><legend className="mb-2 text-sm font-semibold">Learners in a team</legend><div className="flex flex-wrap gap-2">{[2, 3, 4, 5, 6].map((n) => <button key={n} type="button" aria-pressed={size === n} onClick={() => setSize(n)} className={`h-12 w-12 rounded-xl border text-[15px] font-semibold ${size === n ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background'}`}>{n}</button>)}</div></fieldset>}
          <div className="flex flex-col gap-2 sm:flex-row"><button type="button" disabled={busy} onClick={() => void make()} className={MAIN}>{busy ? 'Working…' : teams.length ? 'Give them a team' : 'Make the teams for me'}</button>
            {data.people.length > 3 && !teams.some((team) => team.progress.done.length) && <button type="button" disabled={busy} onClick={() => setPicking(true)} className={SIDE}>Let leaders choose</button>}</div>
        </div>
      )}
      {data && !teams.length && !data.waiting && <p className="text-[15px] text-muted-foreground">This class has no learners yet.</p>}
      {data && !choosing && teams.length > 0 && (
        <div className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
          {now ? <>
            <p className="text-sm font-semibold text-muted-foreground">Step {steps.indexOf(now) + 1} of {steps.length}</p>
            <h3 className="text-lg font-bold">{now[1]}</h3>
            <Bar percent={Math.round((through / teams.length) * 100)} label={`Teams that finished: ${now[1]}`} />
            <p className="text-[15px]">{through ? `${through} of ${plural(teams.length, 'team')} ${through === 1 ? 'has' : 'have'} finished it.` : 'No team has finished it yet.'} It is finished when: {now[2].ready[0].toLowerCase() + now[2].ready.slice(1)}</p>
          </> : <><h3 className="text-lg font-bold">Every team is ready to show</h3><p className="text-[15px]">Let other people use the projects, then put the best moments online.</p></>}
          {data.lessons?.next && <p className="text-[15px]"><strong>Teach next:</strong> week {data.lessons.next.week}, {data.lessons.next.topic}. <Link href={buildSchemeHref({ classId: room, planId: data.lessons.planId })} className="font-semibold text-primary">Scheme of work</Link></p>}
          <div className="flex flex-col gap-2 sm:flex-row">
            {now ? <a href={whatsapp(`${name}: our project teams. This step: ${now[1]}.\nTap your team to see your role, share your ideas and send your report, from class or home. No password needed.\n\n${teams.map(linkOf).join('\n')}`)} target="_blank" rel="noopener noreferrer" className={MAIN}>Send every team its link</a>
              : <Link href={`/dashboard/showcase?class=${room}&add=class`} className={MAIN}>Add to the Showcase</Link>}
            {teams.some((team) => hasBegun(team.progress)) && <a href={whatsapp(classNews(name, teams))} target="_blank" rel="noopener noreferrer" className={SIDE}>Share class news on WhatsApp</a>}
          </div>
        </div>
      )}
      {data && !choosing && teams.length > 0 && <TalkDesk key={room} room={room} name={name} teams={teams} links={teams.map(linkOf).join('\n')} />}
      <div aria-live="polite">{note && <p className="text-[15px] font-medium">{note}</p>}</div>
      {data && !choosing && teams.length > 0 && (
        <ul className="grid gap-4 lg:grid-cols-2">
          {teams.map((team) => {
            const all = TEAM_KINDS[team.progress.kind].steps;
            const next = all.find(([key]) => !team.progress.done.includes(key));
            const late = all.filter(([key]) => data.lessons?.due.includes(key) && !team.progress.done.includes(key));
            const roles = teamRoles(team.progress.kind, team.members, new Date());
            const away = team.members.filter((one) => one.away).map((one) => one.name);
            const work = answersFor(team.progress);
            const written = work.filter((item) => item.answer);
            const ready = isReady(team.progress);
            const stuck = helpedWith(team.progress);
            const undoing = undo?.team === team.id ? undo.step : null;
            return (
              <li key={team.id} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
                <div className="flex items-center justify-between gap-3"><h3 className="min-w-0 break-words text-lg font-bold">{team.name}</h3><span className="shrink-0 text-sm text-muted-foreground">{team.progress.done.length} of {all.length} steps</span></div>
                <Bar percent={Math.round((team.progress.done.length / all.length) * 100)} label={`Steps finished by ${team.name}`} />
                <ul className="space-y-1 text-[15px]">{team.members.map((one, i) => <li key={one.id} className="flex justify-between gap-3"><span className="min-w-0 break-words">{one.name}{one.id === team.progress.leader && <span className="text-muted-foreground"> · Leader</span>}</span><span className="max-w-[55%] text-right text-muted-foreground">{roles[i]}</span></li>)}</ul>
                {written.length > 0 && (
                  <div className={`space-y-2 rounded-xl border p-3 ${ready ? 'border-primary' : 'border-border'}`}>
                    <p className="font-semibold">{ready ? 'Ready for you to check' : `${written.length} of ${work.length} answered`}</p>
                    <dl className="space-y-2 text-[15px]">{written.map((item) => <div key={item.key}><dt className="text-sm text-muted-foreground">{item.ask}</dt><dd className="break-words">{item.answer}</dd></div>)}</dl>
                  </div>
                )}
                <TeamIdeas progress={team.progress} members={team.members} busy={busy} onRemove={(remove) => void ideas(team, { remove })} onClose={(closed) => void ideas(team, { closed })} />
                {(team.progress.auto ?? []).length > 0 && <p className="text-sm text-muted-foreground">Checked by the system: {all.filter(([key]) => team.progress.auto?.includes(key)).map(([, label]) => label).join(', ')}. Not right? Open “Change this team” and tap the step to open it again.</p>}
                {next && !written.length && <p className="text-sm text-muted-foreground">Nothing written yet. No phone? Open their page on the class computer.</p>}
                {stuck.length > 0 && <p className="text-sm font-semibold">They asked for help with: {stuck.join(' ')}</p>}
                {late.length > 0 && <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Taught but not finished: {late.map(([, label]) => label).join(', ')}</p>}
                {away.length > 0 && <p className="text-sm text-muted-foreground">Do not wait for {joinNames(away)}. They missed or did not finish the last two lessons, so they help until they are back.</p>}
                <div className="mt-auto flex flex-col gap-2 pt-1">
                  {next ? <button type="button" onClick={() => void tick(team, next[0])} className={MAIN}>Finished: {next[1]}</button>
                    : team.progress.kind === 'film' ? <Link href={`/dashboard/showcase?class=${room}`} className={MAIN}>Put their film online</Link> : <p className="font-semibold">All steps finished. Ready to show.</p>}
                  <div className="flex flex-wrap items-center justify-between gap-x-5">
                    <a href={whatsapp(`${team.name}: open our page, share your ideas and do this step together, from class or home. No password needed.\n${window.location.origin}${team.path}`)} target="_blank" rel="noopener noreferrer" className={LINK}>Send on WhatsApp</a>
                    {undoing && <button type="button" onClick={() => void tick(team, undoing)} className={LINK}>Undo</button>}
                    <a href={team.path} target="_blank" rel="noopener" className={LINK}>See their page</a>
                  </div>
                </div>
                <details className="border-t border-border text-sm">
                  <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-muted-foreground">Change this team</summary>
                  <div className="space-y-3 pb-2">
                    <label className="block space-y-1 font-semibold"><span>Team name</span><input key={team.name} defaultValue={team.name} maxLength={40} onBlur={(event) => void rename(team, event.target.value)} className={`${FIELD} font-normal`} /></label>
                    <ul>{team.members.map((one) => <li key={one.id} className="flex items-center justify-between gap-3"><span className="min-w-0 break-words">{one.name}{one.grade && <span className="text-muted-foreground"> · {one.grade}</span>}</span><button type="button" disabled={busy} aria-label={`Take ${one.name} out of ${team.name}`} onClick={() => void member(team, one.id, 'remove')} className={LINK}>Take out</button></li>)}</ul>
                    <AddMember room={room} team={team.id} onPick={(one) => void member(team, one.id, 'add')} />
                    <fieldset><legend className="mb-2 font-semibold">Steps finished</legend><div className="flex flex-wrap gap-2">{all.map(([key, label]) => { const done = team.progress.done.includes(key); return <button key={key} type="button" aria-pressed={done} onClick={() => void tick(team, key)} className={`min-h-11 rounded-xl border px-3 text-sm font-semibold ${done ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background'}`}>{done ? '✓ ' : ''}{label}</button>; })}</div></fieldset>
                    <button type="button" onClick={() => void copy(team)} className={LINK}>Copy link</button>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
      {data && !choosing && teams.some((team) => !hasBegun(team.progress)) && data.people.length > 3 && (
        <div className="flex flex-wrap gap-x-5">
          <button type="button" disabled={busy} onClick={() => void make(true)} className={LINK}>Mix the teams again</button>
          {!waiting && teams.every((team) => !hasBegun(team.progress)) && <button type="button" disabled={busy} onClick={() => setPicking(true)} className={LINK}>Let leaders choose their teams</button>}
        </div>
      )}
      {teams.length > 0 && <p className="text-sm text-muted-foreground">New learners get a team by themselves. Teams stay the same until the term ends, then mix again.</p>}
    </section>
  );
}
