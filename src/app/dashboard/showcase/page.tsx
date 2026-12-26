'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { FilmPlayer } from '@/components/showcase/Films';
import { askTeams, type ClassTeamsData } from '@/components/teams/ClassTeams';
import { useAuth } from '@/contexts/auth-context';
import { filmIn, sitePath } from '@/lib/lab/site';

type Item = { id: string; title: string; about: string; film: string | null; online: boolean; first: boolean; school: string; learner: string };
const FIELD = 'mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base font-normal text-foreground';
const LINK = 'inline-flex min-h-11 items-center text-sm font-semibold text-primary disabled:opacity-50';
const problemOf = (error: unknown) => (error instanceof Error && error.message ? error.message : 'Check your internet and try again.');
async function ask(url: string, method = 'GET', body?: unknown) {
  const res = await fetch(url, { cache: 'no-store', method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error);
  return json.data;
}

/** Paste the YouTube link, choose who made it, and it is online. */
function AddFilm({ startClass, onDone }: { startClass: string; onDone: (note: string) => void }) {
  const [rooms, setRooms] = useState<Array<{ id: string; name: string }>>([]);
  const [room, setRoom] = useState(startClass);
  const [people, setPeople] = useState<ClassTeamsData | null>(null);
  const [form, setForm] = useState({ learner: '', link: '', title: '', about: '', agreed: false });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const put = (part: Partial<typeof form>) => setForm((old) => ({ ...old, ...part }));

  useEffect(() => { ask('/api/classes').then((list) => setRooms((list ?? []).filter((one: any) => one.id && one.name).sort((a: any, b: any) => a.name.localeCompare(b.name)))).catch((error) => setProblem(problemOf(error))); }, []);
  useEffect(() => {
    if (!room) return;
    let here = true;
    askTeams(`?class=${room}`).then((data: ClassTeamsData) => { if (here) setPeople(data); }).catch((error) => { if (here) setProblem(problemOf(error)); });
    return () => { here = false; };
  }, [room]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setProblem('');
    try { const { title } = await ask('/api/showcase', 'POST', form); onDone(`“${title}” is online.`); } catch (error) { setProblem(problemOf(error)); } finally { setBusy(false); }
  };
  const teams = (people?.teams ?? []).filter((team) => team.members.length);
  const badLink = !!form.link.trim() && !filmIn(form.link);
  return (
    <form onSubmit={(event) => void save(event)} className="space-y-4 rounded-2xl border border-border bg-card p-5">
      <h2 className="text-lg font-bold text-foreground">Add a film</h2>
      <p className="text-[15px] text-foreground">First put the film on the company or school YouTube channel. Then paste its link here.</p>
      <label className="block text-sm font-semibold text-foreground">Link of the film<input required type="text" inputMode="url" value={form.link} onChange={(event) => put({ link: event.target.value })} placeholder="https://youtu.be/…" className={FIELD} /></label>
      {badLink && <p className="text-sm text-foreground">This is not a YouTube film link yet.</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-semibold text-foreground">Class<select required value={room} onChange={(event) => { setRoom(event.target.value); setPeople(null); put({ learner: '' }); }} className={FIELD}><option value="">Choose a class</option>{rooms.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</select></label>
        <label className="block text-sm font-semibold text-foreground">Who made it?<select required disabled={!people} value={form.learner} onChange={(event) => put({ learner: event.target.value })} className={FIELD}>
          <option value="">{room && !people ? 'Finding the teams…' : 'Choose a team or learner'}</option>
          {teams.length > 0 && <optgroup label="Teams">{teams.map((team) => <option key={team.id} value={team.members[0].id}>{team.name}</option>)}</optgroup>}
          {!!people?.people.length && <optgroup label="One learner">{people.people.filter((one) => !teams.some((team) => team.members[0].id === one.id)).map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</optgroup>}
        </select></label>
      </div>
      <label className="block text-sm font-semibold text-foreground">Name of the film<input value={form.title} maxLength={90} onChange={(event) => put({ title: event.target.value })} placeholder="Leave empty to use its name on YouTube" className={FIELD} /></label>
      <label className="block text-sm font-semibold text-foreground">What happens in it?<textarea value={form.about} maxLength={300} rows={2} onChange={(event) => put({ about: event.target.value })} placeholder="One or two sentences that make people want to watch" className={`${FIELD} py-2`} /></label>
      <label className="flex items-start gap-3 text-[15px] text-foreground"><input type="checkbox" checked={form.agreed} onChange={(event) => put({ agreed: event.target.checked })} className="mt-0.5 h-5 w-5 shrink-0" /><span>I watched all of it. Parents agreed to every child’s face, voice or name in it.</span></label>
      {problem && <p role="alert" className="text-[15px] font-medium text-foreground">{problem}</p>}
      <div className="flex gap-4"><button type="submit" disabled={busy || !form.agreed || badLink} className="min-h-11 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy ? 'Checking the film…' : 'Put online'}</button><button type="button" onClick={() => onDone('')} className={LINK}>Cancel</button></div>
    </form>
  );
}

/** Learners' films and websites: what the public can see, and for staff what is hidden. */
export default function ShowcasePage() {
  const { profile, loading: signingIn } = useAuth();
  const [items, setItems] = useState<Item[] | null>(null);
  const [canAdd, setCanAdd] = useState(false);
  const [adding, setAdding] = useState(false);
  const [startClass, setStartClass] = useState('');
  const [playing, setPlaying] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => ask('/api/showcase').then((data) => { setItems(data.items); setCanAdd(data.canAdd); }).catch((error) => { setItems((old) => old ?? []); setNote(problemOf(error)); }), []);
  useEffect(() => { if (profile?.id) void load(); }, [profile?.id, load]);
  // Opened from a team: ?class=… goes straight to adding its film.
  useEffect(() => { const asked = new URLSearchParams(window.location.search).get('class'); if (asked) { setStartClass(asked); setAdding(true); } }, []);

  const change = async (item: Item, body: { online?: boolean; first?: boolean }) => {
    if (body.online && !window.confirm('Put this online again? Only do this if parents agreed to every child’s face, voice or name in it.')) return;
    setBusy(item.id); setNote('');
    try { await ask('/api/showcase', 'PATCH', { id: item.id, ...body, ...(body.online && { agreed: true }) }); await load(); } catch (error) { setNote(problemOf(error)); } finally { setBusy(''); }
  };

  if (signingIn || !items) return <div role="status" className="p-6 text-[15px] text-muted-foreground">Opening the showcase…</div>;
  const group = (name: string, list: Item[], empty: string) => (
    <section>
      <h2 className="text-lg font-bold text-foreground">{name}</h2>
      {!list.length ? <p className="mt-1 text-[15px] text-foreground">{empty}</p> : (
        <ul className="mt-2 divide-y divide-border rounded-2xl border border-border bg-card">
          {list.map((item) => (
            <li key={item.id} className="px-4 py-3 sm:px-5">
              <p className="break-words text-[15px] font-semibold text-foreground">{item.title}</p>
              {item.about && <p className="break-words text-[15px] text-foreground">{item.about}</p>}
              <p className="text-sm text-muted-foreground">{[item.school, item.learner, canAdd && (item.online ? 'Online' : 'Hidden'), item.first && 'Shown first'].filter(Boolean).join(' · ')}</p>
              <div className="flex flex-wrap gap-x-5">
                {item.film ? <button type="button" onClick={() => setPlaying(item.film)} className={LINK}>Watch</button> : item.online && <a href={sitePath(item.id)} target="_blank" rel="noopener" className={LINK}>Open</a>}
                {canAdd && item.online && <button type="button" disabled={!!busy} onClick={() => void change(item, { first: !item.first })} className={LINK}>{item.first ? 'Stop showing first' : 'Show first'}</button>}
                {canAdd && <button type="button" disabled={!!busy} onClick={() => void change(item, { online: !item.online })} className={LINK}>{item.online ? 'Take down' : 'Put online'}</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 mobile-page-root">
      <header>
        <h1 className="text-2xl font-bold text-foreground">Showcase</h1>
        <p className="mt-1 text-[15px] text-foreground">Films and websites made by our learners. Anyone can see them on the public page.</p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2">
          {canAdd && !adding && <button type="button" onClick={() => { setAdding(true); setNote(''); }} className="min-h-11 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground">Add a film</button>}
          <Link href="/student-projects#made" target="_blank" className={LINK}>See the public page</Link>
        </div>
      </header>
      {note && <p role="status" className="text-[15px] font-medium text-foreground">{note}</p>}
      {adding && canAdd && <AddFilm startClass={startClass} onDone={(done) => { setAdding(false); setNote(done); if (done) void load(); }} />}
      {group('Films', items.filter((item) => item.film), canAdd ? 'No film yet. Teams make them in the AI Film Studio course. When one is ready, press “Add a film”.' : 'No film yet. Your team’s film can be the first.')}
      {group('Websites', items.filter((item) => !item.film), canAdd ? 'No website yet. A learner builds one in the Playground. Open their saved work there and press “Put online”.' : 'No website yet. Build one in the Playground and ask your teacher to put it online.')}
      <FilmPlayer film={playing} onClose={() => setPlaying(null)} />
    </div>
  );
}
