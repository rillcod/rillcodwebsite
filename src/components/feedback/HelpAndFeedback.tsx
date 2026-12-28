'use client';

import { useCallback, useEffect, useState } from 'react';
import { MAIN_BUTTON } from '@/components/people/PeopleList';
import { brandContact } from '@/config/brand';
import { useAuth } from '@/contexts/auth-context';
import { KINDS, STATE_FOR_WRITER, subjectFrom } from '@/lib/feedback/words';
import type { FeedbackType } from '@/lib/feedback/validation';
import { FeedbackThread, type FeedbackRow } from './FeedbackThread';

/** The one place a family, a learner or a school tells us something, and reads our answer. */
export function HelpAndFeedback({ openId = null }: { openId?: string | null }) {
  const { profile } = useAuth();
  const [open, setOpen] = useState<string | null>(openId);
  const [kind, setKind] = useState<FeedbackType>('question');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [sent, setSent] = useState(false);
  const [mine, setMine] = useState<FeedbackRow[]>([]);

  const load = useCallback(async () => {
    const res = await fetch('/api/feedback?mine=1', { cache: 'no-store' }).catch(() => null);
    if (res?.ok) setMine((await res.json()).data ?? []);
  }, []);
  useEffect(() => { if (profile?.id) void load(); }, [load, profile?.id]);

  const send = async () => {
    setBusy(true); setProblem('');
    try {
      const res = await fetch('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: kind, subject: subjectFrom(message), message: message.trim() }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'It was not sent. Your words are still here. Please try again.');
      setMessage(''); setSent(true); void load();
    } catch (cause) { setProblem(cause instanceof Error ? cause.message : 'It was not sent. Your words are still here. Please try again.'); } finally { setBusy(false); }
  };

  if (open) return <div className="mx-auto max-w-2xl p-4"><FeedbackThread id={open} onBack={() => { setOpen(null); void load(); }} onChanged={() => void load()} /></div>;
  const now = KINDS.find((k) => k.key === kind)!;

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 text-foreground">
      <h1 className="text-xl font-bold">Help and feedback</h1>
      {sent ? (
        <div role="status" className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4">
          <p className="font-semibold">We have your message.</p>
          <p className="mt-1 text-sm">Our answer will show on this page, and we will tell you when it is here.</p>
          <button type="button" className="mt-1 min-h-11 pr-4 text-sm font-semibold text-primary" onClick={() => setSent(false)}>Write another</button>
        </div>
      ) : (
        <form className="space-y-3 rounded-2xl border border-border bg-card p-4" onSubmit={(event) => { event.preventDefault(); void send(); }}>
          <div role="group" aria-label="What is it about?" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {KINDS.map((k) => (
              <button key={k.key} type="button" aria-pressed={kind === k.key} onClick={() => setKind(k.key)}
                className={`min-h-11 rounded-xl border px-3 text-sm font-semibold ${kind === k.key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground hover:bg-muted'}`}>{k.label}</button>
            ))}
          </div>
          <label className="block text-sm font-semibold">{now.ask}
            <textarea rows={5} maxLength={5000} value={message} onChange={(event) => setMessage(event.target.value)} className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-base font-normal outline-none focus:border-primary" />
          </label>
          {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
          <button type="submit" disabled={busy || !message.trim()} className={`${MAIN_BUTTON} w-full sm:w-auto`}>{busy ? 'Sending…' : 'Send'}</button>
        </form>
      )}
      {mine.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-border bg-card">
          <h2 className="border-b border-border px-4 py-3 text-sm font-bold">What you told us</h2>
          <ul className="divide-y divide-border">
            {mine.map((row) => (
              <li key={row.id}>
                <button type="button" onClick={() => setOpen(row.id)} className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2 text-left text-sm hover:bg-muted">
                  <span className="min-w-0"><span className="block truncate font-semibold">{row.subject}</span><span className="block text-muted-foreground">{new Date(row.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}</span></span>
                  <span className={`shrink-0 font-semibold ${row.admin_response ? 'text-emerald-800 dark:text-emerald-300' : 'text-muted-foreground'}`}>{row.admin_response && !row.satisfaction_score ? 'Read the answer' : STATE_FOR_WRITER[row.status] ?? row.status}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="text-sm text-muted-foreground">Is it urgent? <a className="inline-flex min-h-11 items-center font-semibold text-primary" href={`tel:${brandContact.phoneShort}`}>Call {brandContact.phoneShort}</a> or <a className="inline-flex min-h-11 items-center font-semibold text-primary" href="https://wa.me/2348116600091" target="_blank" rel="noopener noreferrer">message us on WhatsApp</a>.</p>
    </div>
  );
}
