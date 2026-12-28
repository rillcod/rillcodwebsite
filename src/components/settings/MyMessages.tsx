'use client';

import { useEffect, useState } from 'react';
import { PLAIN_BUTTON } from '@/components/people/PeopleList';

type Key = 'email_enabled' | 'report_published' | 'payment_updates' | 'weekly_summary' | 'streak_reminder' | 'attendance_alerts' | 'marketing_emails';
/** Only what the sending side really checks. A switch that changes nothing is not shown. */
const CHOICES: Array<{ key: Key; label: string; detail: string; roles: string[] }> = [
  { key: 'report_published', label: 'Results', detail: 'When a result is ready', roles: ['student', 'parent'] },
  { key: 'weekly_summary', label: 'How my child is doing', detail: 'Lessons, home practice and attendance', roles: ['parent'] },
  { key: 'payment_updates', label: 'Payments', detail: 'Payments received and money due', roles: ['admin', 'school', 'parent'] },
  { key: 'attendance_alerts', label: 'Learners who need help', detail: 'Missed lessons and low scores', roles: ['admin', 'teacher'] },
  { key: 'streak_reminder', label: 'Practice reminders', detail: 'When there was no practice today', roles: ['student'] },
  { key: 'marketing_emails', label: 'New programmes and offers', detail: 'News about what you can join', roles: ['student', 'parent'] },
  { key: 'email_enabled', label: 'Emails', detail: 'Off: you read our messages in the app only', roles: ['admin', 'teacher', 'school', 'student', 'parent'] },
];

/** What this person wants to hear about. Each tap is saved at once and obeyed by every message. */
export function MyMessages({ role }: { role: string }) {
  const [now, setNow] = useState<Record<Key, boolean> | null>(null);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState<Key | null>(null);
  const [again, setAgain] = useState(0);

  useEffect(() => {
    let gone = false;
    fetch('/api/notifications/preferences', { cache: 'no-store' })
      .then(async (response) => { const json = await response.json().catch(() => ({})); if (!response.ok) throw new Error(); if (!gone) { setNow(json.data); setProblem(''); } })
      .catch(() => { if (!gone) setProblem('Your choices did not load.'); });
    return () => { gone = true; };
  }, [again]);

  async function turn(key: Key) {
    if (!now) return;
    const next = !now[key];
    setSaving(key); setProblem('');
    try {
      const response = await fetch('/api/notifications/preferences', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [key]: next }) });
      if (!response.ok) throw new Error();
      setNow({ ...now, [key]: next });
    } catch { setProblem('That did not save. Please try again.'); } finally { setSaving(null); }
  }

  return (
    <div>
      {problem && <div role="alert" className="mb-3 flex flex-wrap items-center gap-2 text-sm text-destructive">{problem}{!now && <button type="button" className={PLAIN_BUTTON} onClick={() => setAgain((n) => n + 1)}>Try again</button>}</div>}
      {!now && !problem && <p className="text-sm text-muted-foreground">Loading…</p>}
      {now && (
        <ul className="divide-y divide-border">
          {CHOICES.filter((choice) => choice.roles.includes(role)).map((choice) => (
            <li key={choice.key} className="flex items-center justify-between gap-3 py-3">
              <span className="min-w-0"><span className="block font-semibold text-foreground">{choice.label}</span><span className="block text-sm text-muted-foreground">{choice.detail}</span></span>
              <button type="button" role="switch" aria-checked={now[choice.key]} aria-label={choice.label} disabled={saving !== null} onClick={() => void turn(choice.key)}
                className={`min-h-11 min-w-20 shrink-0 rounded-xl border px-3 text-sm font-semibold disabled:opacity-50 ${now[choice.key] ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300' : 'border-border bg-muted text-muted-foreground'}`}>
                {saving === choice.key ? 'Saving…' : now[choice.key] ? 'On' : 'Off'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
