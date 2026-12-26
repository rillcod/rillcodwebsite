'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { joinNames } from '@/lib/attendance/behind';
import { buildSchemeHref } from '@/lib/curriculum/href';
import { isChoosing, PickTeams } from '@/components/teams/PickTeams';
import { nextGuide, nextStep, teamRoles, TEAM_KINDS, type TeamProgress } from '@/lib/teams/teams';

type Person = { id: string; name: string; grade: string | null; room: string | null; team: { id: string; name: string } | null };
type Team = { id: string; name: string; progress: TeamProgress; path: string; members: Array<{ id: string; name: string; grade: string | null; away: boolean }> };
type Room = { id: string; name: string; schools?: { name: string } | null; courses?: { title: string } | null };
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

/** One class at a time: make the teams, tick what each has finished, and send them their page. */
export function ClassTeams() {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [room, setRoom] = useState('');
  const [data, setData] = useState<ClassTeamsData | null>(null);
  const [size, setSize] = useState(5);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [picking, setPicking] = useState(false);

  useEffect(() => { ask('/api/classes').then((list: Room[]) => setRooms((list ?? []).filter((one) => one.id && one.name).sort((a, b) => a.name.localeCompare(b.name)))).catch((error) => setNote(problemOf(error))); }, []);
  const load = useCallback(async (id: string) => {
    try { setData(await ask(`/api/project-groups/teams?class=${id}`)); } catch (error) { setNote(problemOf(error)); }
  }, []);
  // Opened from a scheme or a register: ?class=…
  useEffect(() => { const asked = new URLSearchParams(window.location.search).get('class'); if (asked) { setRoom(asked); void load(asked); } }, [load]);
  const choose = (id: string) => {
    setRoom(id); setData(null); setNote(''); setPicking(false);
    if (id) void load(id);
  };
  const make = async (again = false) => {
    if (again && !window.confirm('Mix the teams that have not started? Teams with a ticked step stay as they are.')) return;
    setBusy(true); setNote('');
    try { const { placed } = await send('POST', { class: room, size, again }); await load(room); setNote(`${placed} learner${placed === 1 ? '' : 's'} placed.`); } catch (error) { setNote(problemOf(error)); } finally { setBusy(false); }
  };
  const tick = async (team: Team, step: string) => {
    const done = !team.progress.done.includes(step);
    const show = (on: boolean) => setData((old) => old && { ...old, teams: old.teams.map((one) => (one.id === team.id ? { ...one, progress: { ...one.progress, done: on ? [...one.progress.done, step] : one.progress.done.filter((key) => key !== step) } } : one)) });
    show(done); setNote('');
    try { await send('PATCH', { team: team.id, step, done }); } catch (error) { show(!done); setNote(problemOf(error)); }
  };
  const member = async (team: Team, learner: string, action: 'add' | 'remove') => {
    setBusy(true); setNote('');
    try { await send('PATCH', { team: team.id, learner, action }); await load(room); } catch (error) { setNote(problemOf(error)); } finally { setBusy(false); }
  };
  const rename = async (team: Team, name: string) => {
    if (!name.trim() || name.trim() === team.name) return;
    try { await send('PATCH', { team: team.id, name }); await load(room); } catch (error) { setNote(problemOf(error)); }
  };
  const copy = async (team: Team) => {
    try { await navigator.clipboard.writeText(`${window.location.origin}${team.path}`); setNote(`Link for ${team.name} copied.`); } catch { setNote('Open the page and copy its address.'); }
  };
  const share = (team: Team) => `https://wa.me/?text=${encodeURIComponent(`${team.name}: see your roles this week and what to do next. No password needed.\n${window.location.origin}${team.path}`)}`;

  const choosing = !!data && (picking || isChoosing(data));
  return (
    <section aria-label="Class teams" className="space-y-4 border-b border-border px-4 py-5 sm:px-6 md:px-10">
      <div className="grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
        <label className="space-y-1 text-sm font-semibold sm:col-span-2"><span>Class</span><select value={room} onChange={(event) => choose(event.target.value)} className={FIELD}><option value="">Choose a class</option>{rooms.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</select></label>
        {data && !choosing && data.waiting > 0 && <>
          <label className="space-y-1 text-sm font-semibold"><span>Learners in a team</span><select value={size} onChange={(event) => setSize(Number(event.target.value))} className={FIELD}>{[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
        </>}
      </div>
      {data && choosing && <PickTeams room={room} data={data} reload={() => load(room)} onClose={() => setPicking(false)} />}
      {data && !choosing && data.waiting > 0 && <button type="button" disabled={busy} onClick={() => void make()} className="min-h-11 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy ? 'Working…' : data.teams.length ? `Place ${data.waiting} learner${data.waiting === 1 ? '' : 's'} without a team` : `Make teams for ${data.waiting} learners`}</button>}
      {data && !choosing && data.people.length > 3 && <div className="flex flex-wrap gap-x-5">
        {data.teams.every((team) => !team.progress.done.length) && <button type="button" disabled={busy} onClick={() => setPicking(true)} className={LINK}>Let leaders choose their teams</button>}
        {data.teams.some((team) => !team.progress.done.length) && <button type="button" disabled={busy} onClick={() => void make(true)} className={LINK}>Mix the teams again</button>}
      </div>}
      {data && <p className="text-sm text-muted-foreground">{data.term}. The system makes the teams when a term opens and gives each new learner a team. They stay the same until the term ends.</p>}
      {data?.lessons && <p className="text-sm">{data.lessons.next ? <><strong>Teach next:</strong> week {data.lessons.next.week}, {data.lessons.next.topic}. </> : 'Every topic is taught. '}<Link href={buildSchemeHref({ classId: room, planId: data.lessons.planId })} className="font-semibold text-primary">Scheme of work</Link></p>}
      {room && !data && !note && <p role="status" className="text-sm text-muted-foreground">Finding the teams…</p>}
      {data && !data.teams.length && !data.waiting && <p className="text-sm text-muted-foreground">This class has no learners yet.</p>}
      {note && <p role="status" className="text-sm font-medium">{note}</p>}
      {data && !choosing && data.teams.length > 0 && (
        <ul className="grid gap-4 lg:grid-cols-2">
          {data.teams.map((team) => {
            const { steps } = TEAM_KINDS[team.progress.kind];
            const late = steps.filter(([key]) => data.lessons?.due.includes(key) && !team.progress.done.includes(key));
            const roles = teamRoles(team.progress.kind, team.members, new Date());
            const away = team.members.filter((one) => one.away).map((one) => one.name);
            return (
              <li key={team.id} className="space-y-3 rounded-2xl border border-border bg-card p-4">
                <div className="flex items-center justify-between gap-3">
                  <input key={team.name} aria-label="Team name" defaultValue={team.name} maxLength={40} onBlur={(event) => void rename(team, event.target.value)} className="min-h-11 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 text-lg font-bold hover:border-border focus:border-primary" />
                  <span className="shrink-0 text-sm text-muted-foreground">{team.progress.done.length} of {steps.length}</span>
                </div>
                <p className="text-sm"><strong>Next:</strong> {nextStep(team.progress) ?? 'Ready to show'}{nextGuide(team.progress) && <span className="block text-muted-foreground">Tick it when: {nextGuide(team.progress)!.ready}</span>}</p>
                {late.length > 0 && <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Taught but not finished: {late.map(([, label]) => label).join(', ')}</p>}
                {away.length > 0 && <p className="text-sm text-muted-foreground">Do not wait for {joinNames(away)}. They missed or did not finish the last two lessons, so they help until they are back.</p>}
                <ul className="text-sm">{team.members.map((one, i) => <li key={one.id} className="flex items-center justify-between gap-3"><span className="min-w-0 break-words">{one.name}{(one.grade || one.id === team.progress.leader) && <span className="text-muted-foreground"> · {[one.grade, one.id === team.progress.leader && 'Leader'].filter(Boolean).join(' · ')}</span>}</span><span className="flex max-w-[60%] shrink-0 items-center gap-3 text-right text-muted-foreground">{roles[i]}<button type="button" disabled={busy} aria-label={`Take ${one.name} out of ${team.name}`} onClick={() => void member(team, one.id, 'remove')} className={LINK}>Remove</button></span></li>)}</ul>
                <AddMember room={room} team={team.id} onPick={(one) => void member(team, one.id, 'add')} />
                <div className="flex flex-wrap gap-2">{steps.map(([key, label]) => { const done = team.progress.done.includes(key); return <button key={key} type="button" aria-pressed={done} onClick={() => void tick(team, key)} className={`min-h-11 rounded-xl border px-3 text-xs font-semibold ${done ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}>{done ? '✓ ' : ''}{label}{data.lessons?.stepWeek[key] ? ` · week ${data.lessons.stepWeek[key]}` : ''}</button>; })}</div>
                <div className="flex flex-wrap gap-x-5"><a href={share(team)} target="_blank" rel="noopener noreferrer" className={LINK}>Send on WhatsApp</a><button type="button" onClick={() => void copy(team)} className={LINK}>Copy link</button><a href={team.path} target="_blank" rel="noopener" className={LINK}>Open team page</a>{team.progress.kind === 'film' && team.progress.done.includes('film') && <Link href={`/dashboard/showcase?class=${room}`} className={LINK}>Put their film online</Link>}</div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
