'use client';

import { useCallback, useEffect, useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { reasonFor } from '@/lib/communication/plain-delivery';
import { moment } from './SentMessages';

const API = '/api/admin/operations-health';
type Unsent = { id: string; job_type: string; error: string | null; attempts: number; retry_count: number; created_at: string; can_retry: boolean };
const KIND: Record<string, string> = { email: 'Email', whatsapp: 'WhatsApp message', in_app: 'Message in the app', assignment_release: 'Notice of a new assignment', progress_report_delivery: 'Notice of a result' };
const day = (at: string) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** Messages that never left us. Old ones are one job, closed together; new ones can be sent again. */
export function UnsentMessages({ onCount }: { onCount: (n: number) => void }) {
  const [rows, setRows] = useState<Unsent[] | null>(null);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${API}?only=unsent`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'The messages that never left could not be read.');
      setRows(json.deadLetters ?? []); onCount((json.deadLetters ?? []).length); setProblem('');
    } catch (cause) { setProblem(cause instanceof Error ? cause.message : 'The messages that never left could not be read.'); }
  }, [onCount]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the server once, then sets what it said
  useEffect(() => { void load(); }, [load]);

  const act = async (body: { action: 'retry' | 'resolve' | 'close_old_emails'; id?: string }) => {
    if (body.action === 'close_old_emails' && !confirm('Close every email older than a day that never left?\n\nThey will not be sent.')) return;
    setBusy(body.id ?? body.action); setProblem('');
    try {
      const res = await fetch(API, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'That did not work. Please try again.');
      await load();
    } catch (cause) { setProblem(cause instanceof Error ? cause.message : 'That did not work. Please try again.'); } finally { setBusy(''); }
  };

  if (problem && !rows) return <p role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">{problem} <button type="button" onClick={() => void load()} className="min-h-11 font-semibold text-primary">Try again</button></p>;
  if (!rows?.length) return null;
  const oldest = rows[rows.length - 1].created_at, newest = rows[0].created_at;
  return (
    <section className="space-y-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm">
      <div>
        <h3 className="text-base font-bold">{rows.length} message{rows.length === 1 ? '' : 's'} never left us</h3>
        <p>{day(oldest) === day(newest) ? day(oldest) : `From ${day(oldest)} to ${day(newest)}`}. Nobody got them. Old news is better closed than sent late.</p>
      </div>
      {problem && <p role="alert" className="font-semibold text-rose-800 dark:text-rose-300">{problem}</p>}
      {rows.some((r) => r.job_type === 'email') && <button type="button" disabled={!!busy} onClick={() => void act({ action: 'close_old_emails' })} className={MAIN_BUTTON}>{busy === 'close_old_emails' ? 'Closing…' : 'Close the old emails'}</button>}
      <details className="rounded-xl border border-border bg-card">
        <summary className="flex min-h-11 cursor-pointer items-center px-3 font-semibold">See each one</summary>
        <ul className="max-h-96 divide-y divide-border overflow-y-auto border-t border-border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <span className="min-w-0"><b className="block">{KIND[r.job_type] ?? 'Message'}, {moment(r.created_at)}</b><span className="text-muted-foreground">{reasonFor({ status: 'failed', error: r.error, internal: false, channel: r.job_type }).why} Tried {r.attempts + r.retry_count} times.</span></span>
              <span className="flex gap-2">
                {r.can_retry && <button type="button" disabled={!!busy} onClick={() => void act({ action: 'retry', id: r.id })} className={PLAIN_BUTTON}>{busy === r.id ? 'Sending…' : 'Send again'}</button>}
                <button type="button" disabled={!!busy} onClick={() => void act({ action: 'resolve', id: r.id })} className={PLAIN_BUTTON}>Close it</button>
              </span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
