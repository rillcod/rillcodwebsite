'use client';

import { useEffect, useState } from 'react';
import type { NewsletterTarget } from '@/lib/newsletters/push';
import { NewsletterSheet } from './NewsletterSheet';
import { FIELD, PRIMARY, type Newsletter } from './types';

type Counts = Record<NewsletterTarget, { people: number; email: number }>;
const GROUPS: Array<{ id: NewsletterTarget; label: string }> = [
  { id: 'parents', label: 'Parents' },
  { id: 'students', label: 'Students' },
  { id: 'teachers', label: 'Teachers' },
  { id: 'schools', label: 'Partner schools' },
  { id: 'all', label: 'Everyone' },
];
const people = (n: number) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'person' : 'people'}`;

export function NewsletterSendSheet({ newsletter, onClose, onSent }: {
  newsletter: Newsletter;
  onClose: () => void;
  onSent: (message: string, sentTo?: NewsletterTarget) => void;
}) {
  const [counts, setCounts] = useState<Counts | null>(null);
  const [schools, setSchools] = useState<Array<{ id: string; name: string }>>([]);
  const [school, setSchool] = useState('');
  const [schedulingOn, setSchedulingOn] = useState(true);
  const [target, setTarget] = useState<NewsletterTarget | null>(null);
  const [email, setEmail] = useState(false);
  const [later, setLater] = useState(false);
  const [when, setWhen] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const res = await fetch(`/api/newsletters/${newsletter.id}/push${school ? `?school_id=${school}` : ''}`, { cache: 'no-store' });
        const json = await res.json();
        if (!current) return;
        if (!res.ok) { setProblem(json.error || 'The number of people could not be counted.'); return; }
        setCounts(json.counts); setSchools(json.schools ?? []); setProblem(null);
        setSchedulingOn(json.schedulingOn !== false);
      } catch {
        if (current) setProblem('Check your internet and open this again.');
      }
    })();
    return () => { current = false; };
  }, [newsletter.id, school]);

  const chosen = target && counts ? counts[target] : null;
  const time = when ? new Date(when) : null;
  const timeOk = !later || (!!time && time.getTime() > Date.now());
  const ready = !!chosen && chosen.people > 0 && timeOk && !sending;

  const send = async () => {
    if (!ready) return;
    setSending(true);
    setProblem(null);
    try {
      const res = await fetch(`/api/newsletters/${newsletter.id}/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target, schoolId: school || undefined, sendEmail: email, scheduleFor: later && time ? time.toISOString() : undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setProblem(json.error || 'It could not be sent. Please try again.'); return; }
      onSent(json.scheduled
        ? `It will go out on ${new Date(json.scheduledFor).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}.`
        : `Sent to ${people(json.delivered)}${email ? `, and by email to ${json.emailed}` : ''}.${json.failed ? ` ${people(json.failed)} could not be reached. Send it again to try them.` : ''}`, json.scheduled ? undefined : target!);
    } catch {
      setProblem('The connection dropped. Check the list to see whether it was sent before you try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <NewsletterSheet title="Send newsletter" onClose={onClose} footer={(
      <button type="button" disabled={!ready} onClick={() => void send()} className={`${PRIMARY} w-full`}>
        {sending ? 'Working…' : !chosen ? 'Choose who gets it' : later ? 'Set the time' : `Send to ${people(chosen.people)}`}
      </button>
    )}>
      {schools.length > 1 && (
        <label className="mb-4 block text-sm font-semibold">School
          <select value={school} onChange={(e) => { setSchool(e.target.value); setCounts(null); }} className={`${FIELD} mt-1`}><option value="">All schools</option>{schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </label>
      )}
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold">Who should get it?</legend>
        {GROUPS.map(({ id, label }) => (
          <label key={id} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-4 ${target === id ? 'border-primary bg-primary/10' : 'border-border bg-card'}`}>
            <input type="radio" name="newsletter-target" checked={target === id} onChange={() => setTarget(id)} className="h-5 w-5 accent-primary" />
            <span className="flex-1 text-sm font-semibold">{label}</span>
            <span className="text-sm tabular-nums text-muted-foreground">{counts ? counts[id].people.toLocaleString('en-GB') : problem ? '' : 'Counting…'}</span>
          </label>
        ))}
      </fieldset>

      <label className="mt-5 flex min-h-12 cursor-pointer items-center gap-3">
        <input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} className="h-5 w-5 shrink-0 accent-primary" />
        <span className="text-sm">
          <span className="font-semibold">Send it by email too</span>
          {chosen && <span className="block text-muted-foreground">{chosen.email.toLocaleString('en-GB')} of them have an email address we can use.</span>}
        </span>
      </label>
      <label className="flex min-h-12 cursor-pointer items-center gap-3">
        <input type="checkbox" checked={later} onChange={(e) => setLater(e.target.checked)} className="h-5 w-5 shrink-0 accent-primary" />
        <span className="text-sm font-semibold">Send it later</span>
      </label>
      {later && (
        <div className="mt-1 space-y-2">
          <input type="datetime-local" aria-label="Day and time to send" value={when} onChange={(e) => setWhen(e.target.value)} className={FIELD} />
          {when && !timeOk && <p className="text-sm text-rose-700 dark:text-rose-300">Choose a time that has not passed.</p>}
          {!schedulingOn && (
            <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-950 dark:text-amber-100">
              Timed sending is switched off, so this will wait until an administrator turns on “Scheduled newsletter publishing” in Automations.
            </p>
          )}
        </div>
      )}
      <p className="mt-3 text-sm text-muted-foreground">People see it in the portal the next time they open it. After sending, you can share its link in the WhatsApp group too.</p>
      {problem && <p role="alert" className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-900 dark:text-rose-100">{problem}</p>}
    </NewsletterSheet>
  );
}
