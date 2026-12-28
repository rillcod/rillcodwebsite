'use client';

import { useEffect, useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { isApplePhone } from '@/lib/parents/send-to-phone';

type Known = { count: number; names: string[]; place: string | null; code: string | null };

/** Opened on the phone by scanning the code on the computer. One button puts every parent in Contacts. */
export function SaveParentsPage({ token }: { token: string }) {
  const [known, setKnown] = useState<Known | null>(null);
  const [problem, setProblem] = useState('');
  const [step, setStep] = useState<'start' | 'opened' | 'done'>('start');
  const [busy, setBusy] = useState(false);
  const url = `/api/parents/phone-file/${token}`;
  useEffect(() => {
    void fetch(url, { cache: 'no-store' }).then(async (res) => { const json = await res.json().catch(() => ({})); if (!res.ok) throw new Error(json.error); setKnown(json); }).catch((error) => setProblem(error?.message || 'The list could not be opened. Please try again.'));
  }, [url]);
  const done = async () => {
    setBusy(true); setProblem('');
    try { const res = await fetch(url, { method: 'POST' }); if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Please try again.'); setStep('done'); }
    catch (error) { setProblem((error as Error).message); } finally { setBusy(false); }
  };
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 bg-background p-5 text-foreground">
      <img src="/logo.png" alt="Rillcod Technologies" className="h-12 w-auto self-start rounded bg-white p-1" />
      {problem && <p role="alert" className="font-semibold text-destructive">{problem}</p>}
      {!known ? !problem && <p>Opening…</p> : step === 'done' ? (
        <><h1 className="text-2xl font-bold">Saved</h1><p>Now open WhatsApp, tap New group and search <b>{known.code ?? known.names[0]?.split(' ')[0]}</b>. Tick the parents and tap Next.</p></>
      ) : known.count === 0 ? <><h1 className="text-2xl font-bold">Nobody new to save</h1><p>Every parent we have is already on your phone.</p></> : (
        <>
          <div><h1 className="text-2xl font-bold">{known.count} {known.count === 1 ? 'parent' : 'parents'}</h1>{known.place && <p className="text-muted-foreground">{known.place}</p>}</div>
          <div className="rounded-2xl border border-border bg-card p-4"><p className="text-muted-foreground">They will show like this:</p><ul className="mt-1 space-y-1 font-semibold">{known.names.map((name) => <li key={name} className="break-words">{name}</li>)}</ul></div>
          <a href={`${url}?file=1`} onClick={() => setStep('opened')} className={`${step === 'start' ? MAIN_BUTTON : PLAIN_BUTTON} w-full`}>{step === 'start' ? 'Save them all' : 'Open it again'}</a>
          {step === 'opened' && <><p>{isApplePhone(navigator) ? `Tap “Add All ${known.count} Contacts”, then come back here.` : 'Open the file and tap Save, then come back here.'}</p><button type="button" disabled={busy} className={`${MAIN_BUTTON} w-full`} onClick={() => void done()}>{busy ? 'Saving…' : 'They are on my phone'}</button></>}
        </>
      )}
    </main>
  );
}
