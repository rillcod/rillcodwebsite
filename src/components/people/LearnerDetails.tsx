'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { fetchActionJson } from '@/lib/async-timeout';
import { FIELD_NAME, sayValue, type ChangeRequest, type LearnerField } from '@/lib/students/change-requests';

export type DetailsOf = { id: string; full_name: string; gender: string | null; date_of_birth: string | null };
const FIELD = 'mt-1 block min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground sm:text-sm';

export async function sendLearnerDetails(learnerId: string, said: { full_name?: string; gender?: string; date_of_birth?: string }): Promise<{ saved: string[]; asked: string[] }> {
  const { response, data } = await fetchActionJson<{ error?: string; saved: string[]; asked: string[] }>('/api/learners/details', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ learner_id: learnerId, ...said }),
  });
  if (!response.ok) throw new Error(data.error || 'It did not save. Please try again.');
  return { saved: data.saved ?? [], asked: data.asked ?? [] };
}

/** Asks once for what is missing. After that the family can only ask the office for a change. */
export function LearnerDetails({ learner, own = false, onSaved }: { learner: DetailsOf; /** The learner is looking at their own page */ own?: boolean; onSaved: (next: DetailsOf) => void }) {
  const [asking, setAsking] = useState(false);
  const [name, setName] = useState(learner.full_name);
  const [gender, setGender] = useState(learner.gender ?? '');
  const [birthday, setBirthday] = useState(learner.date_of_birth ?? '');
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState<Array<Pick<ChangeRequest, 'id' | 'field' | 'from' | 'to'>>>([]);
  const missing = { gender: !learner.gender, date_of_birth: !learner.date_of_birth };
  const gaps = missing.gender || missing.date_of_birth;
  const who = own ? 'you' : learner.full_name.trim().split(/\s+/)[0];
  const show = (field: 'gender' | 'date_of_birth') => asking || missing[field];

  function startAsking() {
    setAsking(true);
    fetch(`/api/learners/details?learner_id=${learner.id}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => setWaiting(j?.waiting ?? [])).catch(() => { /* they can still ask */ });
  }

  // What we have now beside what they want, so nobody sends a change by mistake.
  const changes = ([
    ['full_name', learner.full_name, name.trim()], ['gender', learner.gender, gender], ['date_of_birth', learner.date_of_birth, birthday],
  ] as Array<[LearnerField, string | null, string]>).filter(([, now, next]) => now && next && next !== now);

  async function save() {
    setBusy(true);
    try {
      const said = {
        ...(asking && name.trim() !== learner.full_name ? { full_name: name.trim() } : {}),
        ...(gender && gender !== learner.gender ? { gender } : {}),
        ...(birthday && birthday !== learner.date_of_birth ? { date_of_birth: birthday } : {}),
      };
      const { saved, asked } = await sendLearnerDetails(learner.id, said);
      toast.success([saved.length > 0 && 'Saved. Thank you.', asked.length > 0 && 'Your change was sent to the office.'].filter(Boolean).join(' '));
      setAsking(false);
      onSaved({ ...learner, gender: saved.includes('gender') ? gender : learner.gender, date_of_birth: saved.includes('date_of_birth') ? birthday : learner.date_of_birth });
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'It did not save. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!gaps && !asking) return own ? null : <button type="button" onClick={startAsking} className="min-h-10 text-sm font-semibold text-primary underline underline-offset-4">Name, gender or birthday wrong? Ask for a change</button>;
  const ready = (gender && gender !== learner.gender) || (birthday && birthday !== learner.date_of_birth) || (asking && name.trim().length > 2 && name.trim() !== learner.full_name);

  return (
    <form className="rounded-2xl border border-border bg-card p-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <p className="font-bold text-foreground">{asking ? 'What should it be?' : `Tell us about ${who}`}</p>
      <p className="text-sm text-muted-foreground">{asking ? 'Change only what is wrong. The office will check it.' : 'You only fill this once.'}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {asking && <label className="text-sm font-semibold text-foreground sm:col-span-2">Full name<input className={FIELD} value={name} onChange={(e) => setName(e.target.value)} /></label>}
        {show('gender') && <label className="text-sm font-semibold text-foreground">Gender<select className={FIELD} value={gender} onChange={(e) => setGender(e.target.value)}><option value="">Choose</option><option value="male">Boy</option><option value="female">Girl</option></select></label>}
        {show('date_of_birth') && <label className="text-sm font-semibold text-foreground">Birthday<input type="date" className={FIELD} value={birthday} onChange={(e) => setBirthday(e.target.value)} /></label>}
      </div>
      {asking && changes.length > 0 && (
        <div className="mt-3 rounded-xl bg-muted p-3 text-sm text-foreground">
          <p className="font-semibold">You are asking us to change</p>
          <ul>{changes.map(([field, now, next]) => <li key={field} className="break-words">{FIELD_NAME[field]}: {sayValue(field, now)} → <b>{sayValue(field, next)}</b></li>)}</ul>
        </div>
      )}
      {asking && waiting.length > 0 && <p className="mt-3 text-sm text-muted-foreground">Already asked, waiting for the office: {waiting.map((w) => `${FIELD_NAME[w.field]} to ${sayValue(w.field, w.to)}`).join(', ')}.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="submit" disabled={busy || !ready} className={MAIN_BUTTON}>{busy ? 'Saving…' : asking ? 'Ask for this change' : 'Save'}</button>
        {asking && <button type="button" className={PLAIN_BUTTON} onClick={() => { setAsking(false); setName(learner.full_name); setGender(learner.gender ?? ''); setBirthday(learner.date_of_birth ?? ''); }}>Cancel</button>}
      </div>
    </form>
  );
}

/** On the learner's own first page, and only while something is missing. */
export function MyMissingDetails() {
  const [me, setMe] = useState<DetailsOf | null>(null);
  useEffect(() => {
    let left = false;
    fetch('/api/learners/details', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (!left && j?.learner) setMe(j.learner); }).catch(() => { /* asked again next time */ });
    return () => { left = true; };
  }, []);
  return me && (!me.gender || !me.date_of_birth) ? <LearnerDetails learner={me} own onSaved={setMe} /> : null;
}
