'use client';

import { useEffect, useState } from 'react';
import { askTeams, type ClassTeamsData } from '@/components/teams/ClassTeams';
import { filmIn } from '@/lib/lab/site';

export type Adding = 'film' | 'class';
type Room = { id: string; name: string; school_id: string | null; term_id: string | null };
const FIELD = 'mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base font-normal text-foreground';
const LABEL = 'block text-sm font-semibold text-foreground';
const MOST = 60 * 1024 * 1024;
export const problemOf = (error: unknown) => (error instanceof Error && error.message ? error.message : 'Check your internet and try again.');
export async function ask(url: string, method = 'GET', body?: unknown) {
  const res = await fetch(url, { cache: 'no-store', method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error);
  return json.data;
}

/** Before something goes on the website: whose consent form is in the app, and whose must be checked on paper. */
function ConsentForms({ about, forms }: { about: Array<{ id: string; name: string }>; forms: string[] | null }) {
  if (!forms || !about.length) return null;
  const missing = about.filter((one) => !forms.includes(one.id));
  if (!missing.length) return <p className="text-[15px] text-foreground">{about.length === 1 ? 'Consent form: in the app.' : 'Consent forms: all in the app.'}</p>;
  if (about.length === 1) return <p className="text-[15px] text-foreground">Consent form: not in the app. Check the paper form.</p>;
  return (
    <details className="text-[15px] text-foreground">
      <summary className="min-h-11 cursor-pointer py-2.5">Consent forms in the app: {about.length - missing.length} of {about.length}. Check the paper forms for the rest.</summary>
      <p className="pb-2">{missing.map((one) => one.name).join(', ')}</p>
    </details>
  );
}

/**
 * The one form for putting something in the showcase: a film learners made, or a class at work.
 * A class post stays with the class and the school unless the teacher chooses the website.
 */
export function AddToShowcase({ kind, startClass, onDone }: { kind: Adding; startClass: string; onDone: (note: string) => void }) {
  const inClass = kind === 'class';
  const [rooms, setRooms] = useState<Room[]>([]);
  const [room, setRoom] = useState(startClass);
  const [people, setPeople] = useState<ClassTeamsData | null>(null);
  const [forms, setForms] = useState<string[] | null>(null);
  const [form, setForm] = useState({ learner: '', link: '', title: '', about: '', everyone: false, report: false, agreed: false });
  const [file, setFile] = useState<File | null>(null);
  // Kept, so a second try does not send the same video again.
  const [sent, setSent] = useState<{ file: File; id: string; room: string; report: boolean } | null>(null);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const put = (part: Partial<typeof form>) => setForm((old) => ({ ...old, ...part }));

  useEffect(() => { ask('/api/classes').then((list) => setRooms((list ?? []).filter((one: any) => one.id && one.name).sort((a: any, b: any) => a.name.localeCompare(b.name)))).catch((error) => setProblem(problemOf(error))); }, []);
  useEffect(() => {
    if (!room) return;
    let here = true;
    askTeams(`?class=${room}`).then((data: ClassTeamsData) => { if (here) setPeople(data); }).catch((error) => { if (here) setProblem(problemOf(error)); });
    // The post can still be made if this cannot be read. The teacher confirms either way.
    ask(`/api/showcase?forms=${room}`).then((data) => { if (here) setForms(data.learners); }).catch(() => { if (here) setForms(null); });
    return () => { here = false; };
  }, [room]);

  const video = !!file?.type.startsWith('video/');
  const report = inClass && video && form.report;
  const anyone = !inClass || form.everyone || report;
  const badLink = !!form.link.trim() && !filmIn(form.link);
  const tooBig = !!file && file.size > MOST;
  const ready = (inClass ? !!file || !!form.link.trim() : true) && !badLink && !tooBig && (!anyone || form.agreed);

  /** Puts the file in the school's gallery, where reports find it too. */
  const send = async (): Promise<string | undefined> => {
    if (!inClass || !file) return undefined;
    if (sent && sent.file === file && sent.room === room && sent.report === report) return sent.id;
    const place = rooms.find((one) => one.id === room);
    if (!place?.school_id) throw new Error('This class has no school yet, so it has no place for photos. Put the video on YouTube and paste its link.');
    const data = new FormData();
    data.append('file', file);
    data.append('title', form.title.trim() || 'Our class at work');
    data.append('category', report ? 'capstone' : 'classroom');
    if (place.term_id) data.append('term_id', place.term_id);
    if (report) data.append('is_capstone', 'true');
    const res = await fetch(`/api/schools/${place.school_id}/gallery`, { method: 'POST', body: data });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error);
    setSent({ file, id: json.item.id, room, report });
    return json.item.id;
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setProblem('');
    setBusy(file ? 'Sending… keep this page open' : 'Checking the film…');
    try {
      const media = await send();
      const { title, online } = await ask('/api/showcase', 'POST', {
        learner: form.learner, title: form.title || (inClass ? 'Our class at work' : ''), about: form.about, agreed: form.agreed,
        ...(media ? { media } : { link: form.link }), ...(inClass && { room, everyone: form.everyone }),
      });
      onDone(online ? `“${title}” is online.` : `“${title}” is saved. Your class and the school can see it.`);
    } catch (error) { setProblem(problemOf(error)); } finally { setBusy(''); }
  };

  const teams = (people?.teams ?? []).filter((team) => team.members.length);
  // A team's film is about everyone in the team.
  const team = inClass ? undefined : teams.find((one) => one.members[0].id === form.learner);
  const about = team?.members ?? (people?.people ?? []).filter((one) => (form.learner ? one.id === form.learner : inClass));
  return (
    <form onSubmit={(event) => void save(event)} className="space-y-4 rounded-2xl border border-border bg-card p-5">
      <h2 className="text-lg font-bold text-foreground">{inClass ? 'Add a class photo or video' : 'Add a film'}</h2>
      {!inClass && <p className="text-[15px] text-foreground">First put the film on the company or school YouTube channel. Then paste its link here.</p>}
      {inClass && !form.link && (
        <label className={LABEL}>Photo or video from your phone<input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="mt-1 block w-full rounded-xl border border-border bg-background p-3 text-[15px] font-normal text-foreground" /></label>
      )}
      {tooBig && <p role="alert" className="text-[15px] font-medium text-foreground">This video is {Math.round(file.size / 1024 / 1024)} MB. The most is 60 MB. Choose a shorter one, or put it on YouTube and paste its link.</p>}
      {(!file || tooBig || !inClass) && <label className={LABEL}>{inClass ? 'Or a YouTube link, for a long video' : 'Link of the film'}<input required={!inClass} type="text" inputMode="url" value={form.link} onChange={(event) => { put({ link: event.target.value }); if (event.target.value) setFile(null); }} placeholder="https://youtu.be/…" className={FIELD} /></label>}
      {badLink && <p className="text-sm text-foreground">This is not a YouTube film link yet.</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={LABEL}>Class<select required value={room} onChange={(event) => { setRoom(event.target.value); setPeople(null); setForms(null); put({ learner: '' }); }} className={FIELD}><option value="">Choose a class</option>{rooms.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</select></label>
        <label className={LABEL}>{inClass ? 'Who is it about?' : 'Who made it?'}<select required={!inClass} disabled={!people} value={form.learner} onChange={(event) => put({ learner: event.target.value })} className={FIELD}>
          <option value="">{room && !people ? 'Finding the learners…' : inClass ? 'The whole class' : 'Choose a team or learner'}</option>
          {!inClass && teams.length > 0 && <optgroup label="Teams">{teams.map((team) => <option key={team.id} value={team.members[0].id}>{team.name}</option>)}</optgroup>}
          {!!people?.people.length && <optgroup label="One learner">{people.people.filter((one) => inClass || !teams.some((team) => team.members[0].id === one.id)).map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</optgroup>}
        </select></label>
      </div>
      <label className={LABEL}>{inClass ? 'What is it?' : 'Name of the film'}<input value={form.title} maxLength={90} onChange={(event) => put({ title: event.target.value })} placeholder={inClass ? 'Our robot turns by itself' : 'Leave empty to use its name on YouTube'} className={FIELD} /></label>
      <label className={LABEL}>{inClass ? 'What did they do or learn?' : 'What happens in it?'}<textarea value={form.about} maxLength={300} rows={2} onChange={(event) => put({ about: event.target.value })} placeholder={inClass ? 'One or two sentences' : 'One or two sentences that make people want to watch'} className={`${FIELD} py-2`} /></label>
      {inClass && (
        <fieldset>
          <legend className={LABEL}>Who can see it?</legend>
          {([[false, 'Only this class and the school'], [true, 'Everyone, on our website']] as const).map(([value, words]) => <label key={words} className="flex min-h-11 items-center gap-3 text-[15px] text-foreground"><input type="radio" name="who-sees" checked={form.everyone === value} onChange={() => put({ everyone: value })} className="h-5 w-5 shrink-0" />{words}</label>)}
        </fieldset>
      )}
      {inClass && video && <label className="flex items-start gap-3 text-[15px] text-foreground"><input type="checkbox" checked={form.report} onChange={(event) => put({ report: event.target.checked })} className="mt-0.5 h-5 w-5 shrink-0" /><span>Use it in the school report. Anyone holding the printed report can scan a code and watch it.</span></label>}
      {anyone && <ConsentForms about={about} forms={forms} />}
      {anyone && <label className="flex items-start gap-3 text-[15px] text-foreground"><input type="checkbox" name="agreed" checked={form.agreed} onChange={(event) => put({ agreed: event.target.checked })} className="mt-0.5 h-5 w-5 shrink-0" /><span>I {inClass ? 'looked at' : 'watched'} all of it. Parents agreed to every child’s face, voice or name in it.</span></label>}
      {problem && <p role="alert" className="text-[15px] font-medium text-foreground">{problem}</p>}
      <div className="flex flex-wrap gap-4"><button type="submit" disabled={!!busy || !ready} className="min-h-11 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy || (inClass && !form.everyone ? 'Save' : 'Put online')}</button><button type="button" disabled={!!busy} onClick={() => onDone('')} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary disabled:opacity-50">Cancel</button></div>
    </form>
  );
}
