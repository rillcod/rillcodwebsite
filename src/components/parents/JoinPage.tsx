'use client';

import { useCallback, useEffect, useState } from 'react';
import { MAIN_BUTTON } from '@/components/people/PeopleList';

const FIELD = 'mt-1 min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base font-normal text-foreground outline-none focus:border-primary';
type Place = { code: string; className: string | null; school: string | null };
type Answer = { id: string; found: boolean; group: string | null };

/** A parent says who their child is and joins the group. No password, no account. */
export function JoinPage({ code }: { code: string }) {
  const [place, setPlace] = useState<Place | null>(null);
  const [typed, setTyped] = useState('');
  const [child, setChild] = useState('');
  const [parent, setParent] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const ask = useCallback(async (body?: object) => {
    const res = await fetch(`/api/join/${encodeURIComponent(place?.code ?? code)}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' }).catch(() => null);
    const json = await res?.json().catch(() => ({}));
    if (!res?.ok) throw new Error(json?.error || 'Please check your internet and try again.');
    return json.data;
  }, [code, place?.code]);
  useEffect(() => {
    if (code && !place) void ask().then(setPlace).catch((cause: Error) => setProblem(cause.message));
  }, [ask, code, place]);

  const send = async () => {
    setBusy(true); setProblem('');
    try { setAnswer(await ask({ child, parent, phone, email })); } catch (cause) { setProblem((cause as Error).message); } finally { setBusy(false); }
  };
  const card = 'space-y-4 rounded-3xl border border-border bg-card p-5';

  return (
    <main className="min-h-dvh bg-background px-4 py-8 text-foreground">
      <div className="mx-auto max-w-md space-y-4">
        <div>
          <p className="text-sm font-semibold text-muted-foreground">Rillcod Technologies</p>
          <h1 className="mt-1 text-2xl font-bold">Join the parents’ group</h1>
          {place && <p className="mt-1 text-muted-foreground">{[place.school, place.className?.split('·').pop()?.trim()].filter(Boolean).join(', ')}</p>}
        </div>
        {!place ? (!code || problem ? (
          <form className={card} onSubmit={(event) => { event.preventDefault(); window.location.assign(`/join/${encodeURIComponent(typed.trim())}`); }}>
            {problem && <p role="alert" className="text-destructive">{problem}</p>}
            <label className="block font-semibold">Code from the teacher<input className={`${FIELD} uppercase`} value={typed} autoCapitalize="characters" autoCorrect="off" spellCheck={false} placeholder="REG-B4-6" onChange={(event) => setTyped(event.target.value)} /></label>
            <button type="submit" disabled={!typed.trim()} className={`${MAIN_BUTTON} w-full`}>Continue</button>
          </form>
        ) : <p className="text-muted-foreground">Opening…</p>) : answer ? (
          <div className={card} role="status">
            {answer.group ? (
              <>
                <p className="text-lg font-bold">Thank you, {parent.trim()}.</p>
                <p>Tap the button, then tap Join in WhatsApp.</p>
                <a href={answer.group} className={`${MAIN_BUTTON} inline-flex w-full items-center justify-center`} onClick={() => { void fetch(`/api/join/${encodeURIComponent(place.code)}`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tapped: answer.id }) }).catch(() => {}); }}>Join the group on WhatsApp</a>
              </>
            ) : (
              <>
                <p className="text-lg font-bold">We have your number.</p>
                <p>{answer.found ? 'The teacher will add you to the group.' : `We did not find “${child.trim()}” by that name here. The teacher will check and add you.`}</p>
              </>
            )}
            <button type="button" className="min-h-11 font-semibold text-primary" onClick={() => { setAnswer(null); setChild(''); }}>{answer.found ? 'Add another child' : 'Change the name'}</button>
          </div>
        ) : (
          <form className={card} onSubmit={(event) => { event.preventDefault(); void send(); }}>
            <label className="block font-semibold">Your child’s first name and surname<input className={FIELD} value={child} autoComplete="off" onChange={(event) => setChild(event.target.value)} /></label>
            <label className="block font-semibold">Your name<input className={FIELD} value={parent} autoComplete="name" onChange={(event) => setParent(event.target.value)} /></label>
            <label className="block font-semibold">Your WhatsApp number<input className={FIELD} type="tel" inputMode="tel" autoComplete="tel" value={phone} placeholder="0803 123 4567" onChange={(event) => setPhone(event.target.value)} /></label>
            <label className="block font-semibold">Your email<input className={FIELD} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={email} placeholder="If you have one" onChange={(event) => setEmail(event.target.value)} /></label>
            {problem && <p role="alert" className="text-destructive">{problem}</p>}
            <button type="submit" disabled={busy || !child.trim() || !parent.trim() || !phone.trim()} className={`${MAIN_BUTTON} w-full`}>{busy ? 'Sending…' : 'Continue'}</button>
            <p className="text-sm text-muted-foreground">Only Rillcod and your child’s teacher will use your number and email.</p>
          </form>
        )}
      </div>
    </main>
  );
}
