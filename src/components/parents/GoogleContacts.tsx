'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';

type Status = { ready: boolean; on?: boolean; email?: string | null; checked_at?: string | null; result?: { added: number; renamed: number; left: number; total: number } | null; problem?: string | null };
const BACK: Record<string, string> = {
  no: 'Google was not connected.',
  untick: 'Google was not connected, because the box about your contacts was not ticked. Connect again and tick it.',
  again: 'Google was not connected. Please try again.',
};
const people = (n: number) => `${n} ${n === 1 ? 'parent' : 'parents'}`;
const when = (iso: string) => new Date(iso).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' });

/** For the office: join a Google account once, and parents are kept there every night. */
export function GoogleContacts({ onUpdated }: { onUpdated: () => Promise<void> }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [stopping, setStopping] = useState(false);
  const started = useRef(false);

  const send = useCallback(async (what: 'start' | 'update' | 'stop') => {
    setBusy(what); setNote('');
    try {
      const res = await fetch('/api/google-contacts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ do: what }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'That did not work. Please try again.');
      if (what === 'start') { window.location.assign(json.url); return; }
      setStatus(json); setStopping(false);
      if (what === 'update') await onUpdated();
    } catch (cause) { setNote(cause instanceof Error ? cause.message : 'That did not work. Please try again.'); }
    setBusy('');
  }, [onUpdated]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const res = await fetch('/api/google-contacts', { cache: 'no-store' }).catch(() => null);
      if (!res?.ok) return;
      const now = await res.json() as Status;
      setStatus(now);
      const url = new URL(window.location.href), said = url.searchParams.get('google');
      if (!said) return;
      url.searchParams.delete('google');
      window.history.replaceState(null, '', url);
      if (said === 'on' && now.on) await send('update'); else if (BACK[said]) setNote(BACK[said]);
    })();
  }, [send]);

  if (!status?.ready) return null;
  const { on, result } = status;
  return (
    <section aria-label="Google Contacts" className="mt-3 border-t border-border pt-3 text-sm">
      <p className="font-bold">Google Contacts</p>
      {!on ? (
        <>
          <p className="mt-0.5 text-muted-foreground">Connect one Google account. Parents then go there every night, and to every phone that uses the account. Nobody is added twice.</p>
          <button type="button" disabled={!!busy} className={`${MAIN_BUTTON} mt-2`} onClick={() => void send('start')}>{busy ? 'Opening Google…' : 'Connect Google'}</button>
        </>
      ) : (
        <>
          <p className="mt-0.5 break-words text-muted-foreground">
            {status.email ? `Connected to ${status.email}. ` : 'Connected. '}
            {busy === 'update' ? 'Sending parents to Google…' : result && status.checked_at ? `${people(result.total)} there, under the label “Rillcod parents” and a label for each school. Last checked ${when(status.checked_at)}.` : 'No parents sent yet.'}
          </p>
          {result && !busy && (result.added > 0 || result.renamed > 0 || result.left > 0) && (
            <p className="mt-1 text-muted-foreground">
              {[result.added ? `${result.added} added` : '', result.renamed ? `${result.renamed} renamed` : ''].filter(Boolean).join(', ')}{result.added || result.renamed ? ' last time. ' : ''}
              {result.left > 0 && `${result.left} left as you have ${result.left === 1 ? 'it' : 'them'}, because you saved, renamed or removed ${result.left === 1 ? 'it' : 'them'} yourself.`}
            </p>
          )}
          {status.problem && !busy && !note && <p role="alert" className="mt-1 font-medium text-amber-800 dark:text-amber-300">{status.problem}</p>}
          {stopping ? (
            <div className="mt-2"><p>Stop sending parents to Google? Those already there will stay.</p>
              <div className="mt-2 flex flex-wrap gap-2"><button type="button" disabled={!!busy} className={MAIN_BUTTON} onClick={() => void send('stop')}>Yes, disconnect</button><button type="button" className={PLAIN_BUTTON} onClick={() => setStopping(false)}>Keep it</button></div></div>
          ) : (
            <div className="mt-2 flex flex-wrap gap-2">
              {status.problem?.includes('connect again') && <button type="button" disabled={!!busy} className={MAIN_BUTTON} onClick={() => void send('start')}>Connect again</button>}
              <button type="button" disabled={!!busy} className={PLAIN_BUTTON} onClick={() => void send('update')}>{busy === 'update' ? 'Updating…' : 'Update now'}</button>
              <button type="button" disabled={!!busy} className="min-h-11 px-2 font-semibold text-muted-foreground" onClick={() => setStopping(true)}>Disconnect</button>
            </div>
          )}
        </>
      )}
      {note && <p role="alert" className="mt-2 text-destructive">{note}</p>}
    </section>
  );
}
