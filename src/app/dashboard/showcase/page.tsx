'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { AddToShowcase, ask, problemOf, type Adding } from '@/components/showcase/AddToShowcase';
import { FilmPlayer, type Clip, type Showing } from '@/components/showcase/Films';
import { MakePost, type PostAbout } from '@/components/showcase/MakePost';
import { useAuth } from '@/contexts/auth-context';
import { sitePath } from '@/lib/lab/site';

type Item = { id: string; title: string; about: string; film: string | null; clip: Clip | null; inClass: boolean; room: string; online: boolean; first: boolean; school: string; learner: string };
const LINK = 'inline-flex min-h-11 items-center text-sm font-semibold text-primary disabled:opacity-50';

/** Learners' films and websites: what the public can see, and for staff what is hidden. */
export default function ShowcasePage() {
  const { profile, loading: signingIn } = useAuth();
  const [items, setItems] = useState<Item[] | null>(null);
  const [canAdd, setCanAdd] = useState(false);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [startClass, setStartClass] = useState('');
  const [playing, setPlaying] = useState<Showing | null>(null);
  const [posting, setPosting] = useState<PostAbout | null>(null);
  const office = profile?.role === 'admin';
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => ask('/api/showcase').then((data) => { setItems(data.items); setCanAdd(data.canAdd); }).catch((error) => { setItems((old) => old ?? []); setNote(problemOf(error)); }), []);
  useEffect(() => { if (profile?.id) void load(); }, [profile?.id, load]);
  // Opened from a team or a class: ?class=… goes straight to adding its film, and &add=class to a class photo or video.
  useEffect(() => { const asked = new URLSearchParams(window.location.search); const room = asked.get('class'), moment = asked.get('add') === 'class'; if (room) setStartClass(room); if (room || moment) setAdding(moment ? 'class' : 'film');  }, []);

  // “Make a post about it” beside an article opens here with ?article=….
  useEffect(() => { const article = new URLSearchParams(window.location.search).get('article'); if (office && article) setPosting({ kind: 'article', id: article }); }, [office]);

  const change = async (item: Item, body: { online?: boolean; first?: boolean }) => {
    if (body.online && !window.confirm('Put this online again? Only do this if parents agreed to every child’s face, voice or name in it.')) return;
    setBusy(item.id); setNote('');
    try { await ask('/api/showcase', 'PATCH', { id: item.id, ...body, ...(body.online && { agreed: true }) }); await load(); } catch (error) { setNote(problemOf(error)); } finally { setBusy(''); }
  };

  const remove = async (item: Item) => {
    if (!window.confirm(`Delete “${item.title}” for good? ${item.clip ? 'The photo or video goes too, also from the school report.' : 'The film stays on YouTube.'}`)) return;
    setBusy(item.id); setNote('');
    try { await ask('/api/showcase', 'DELETE', { id: item.id }); await load(); } catch (error) { setNote(problemOf(error)); } finally { setBusy(''); }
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
              <p className="text-sm text-muted-foreground">{[item.school, item.room, item.learner, canAdd && (item.online ? 'Online' : item.inClass ? 'Only the class and the school' : 'Hidden'), item.first && 'Shown first'].filter(Boolean).join(' · ')}</p>
              <div className="flex flex-wrap gap-x-5">
                {item.film || item.clip ? <button type="button" onClick={() => setPlaying(item)} className={LINK}>{item.clip?.kind === 'image' ? 'See photo' : 'Watch'}</button> : item.online && <a href={sitePath(item.id)} target="_blank" rel="noopener" className={LINK}>Open</a>}
                {office && item.online && <button type="button" onClick={() => setPosting({ kind: 'work', id: item.id })} className={LINK}>Make a post</button>}
                {canAdd && item.online && <button type="button" disabled={!!busy} onClick={() => void change(item, { first: !item.first })} className={LINK}>{item.first ? 'Stop showing first' : 'Show first'}</button>}
                {canAdd && <button type="button" disabled={!!busy} onClick={() => void change(item, { online: !item.online })} className={LINK}>{item.online ? (item.inClass ? 'Take off the website' : 'Take down') : 'Put online'}</button>}
                {canAdd && item.inClass && <button type="button" disabled={!!busy} onClick={() => void remove(item)} className={LINK}>Delete</button>}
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
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2">
          {canAdd && !adding && ([['class', 'Add a class photo or video'], ['film', 'Add a film']] as const).map(([kind, words]) => <button key={kind} type="button" onClick={() => { setAdding(kind); setNote(''); }} className="min-h-11 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground">{words}</button>)}
          {office && !adding && <button type="button" onClick={() => setPosting({ kind: 'own' })} className={LINK}>Make a post</button>}
          {office && !adding && <button type="button" onClick={() => setPosting({ kind: 'results' })} className={LINK}>Post about results</button>}
          {office && !adding && <Link href="/dashboard/office?workspace=newsletters&write=article" className={LINK}>Write an article</Link>}
          <Link href="/student-projects#made" target="_blank" className={LINK}>See the public page</Link>
        </div>
      </header>
      {note && <p role="status" className="text-[15px] font-medium text-foreground">{note}</p>}
      {adding && canAdd && <AddToShowcase key={adding} kind={adding} startClass={startClass} onDone={(done) => { setAdding(null); setNote(done); if (done) void load(); }} />}
      {group('In class', items.filter((item) => item.inClass), canAdd ? 'Nothing yet. Film or photograph your class at work, then press “Add a class photo or video”.' : 'Nothing yet. Photos and videos of your class will be here.')}
      {group('Films', items.filter((item) => item.film && !item.inClass), canAdd ? 'No film yet. Teams make them in the AI Film Studio course. When one is ready, press “Add a film”.' : 'No film yet. Your team’s film can be the first.')}
      {group('Websites', items.filter((item) => !item.film && !item.inClass), canAdd ? 'No website yet. A learner builds one in the Playground. Open their saved work there and press “Put online”.' : 'No website yet. Build one in the Playground and ask your teacher to put it online.')}
      {posting && <MakePost key={'id' in posting ? posting.id : posting.kind} about={posting} onClose={() => setPosting(null)} />}
      <FilmPlayer film={playing?.film} clip={playing?.clip} onClose={() => setPlaying(null)} />
    </div>
  );
}
