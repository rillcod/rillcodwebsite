'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useOfficeOptional } from './OfficeContext';
import { MessageTiming } from './MessageTiming';
import { termWeekOn, type TermDates, type TimedMessage, type Timing } from '@/lib/communication/message-timing';
import { watToday } from '@/lib/notifications/term-window';

type Controls = {
  automatic_messages_enabled: boolean;
  messages_per_person_per_day: number;
  customer_followup_enabled: boolean;
  retention_streaks_enabled: boolean;
  marketing_enabled: boolean;
  lead_nurture_enabled: boolean;
  form_followup_enabled: boolean;
  parent_invites_enabled: boolean;
  newsletter_auto_publish_enabled: boolean;
  parent_update_enabled: boolean;
  week_done_enabled: boolean;
  missed_class_enabled: boolean;
  help_hour_enabled: boolean;
  assignment_reminders_enabled: boolean;
  timings: Record<TimedMessage, Timing>;
};

type Week = { sent: number; people: number; most: number; held: number };

const LIMITS = [1, 2, 3, 5, 10];

type Channels = { whatsappApiApproved: boolean; whatsappApiMode: 'off' | 'review' | 'approved'; manualWhatsAppUrl: string };

type SwitchKey = Exclude<keyof Controls, 'messages_per_person_per_day' | 'timings'>;

const GROUPS: Array<{ title: string; description: string; rows: Array<{ key?: SwitchKey; label: string; detail: string; timing?: TimedMessage }> }> = [
  {
    title: 'News and reminders',
    description: '',
    rows: [
      { key: 'parent_update_enabled', timing: 'parent_update', label: 'How your child is doing', detail: 'What was taught, attendance, home practice and tests of the last 30 days, by email.' },
      { key: 'week_done_enabled', timing: 'week_done', label: 'Your child finished a week', detail: 'Goes when the teacher marks that week as taught.' },
      { key: 'missed_class_enabled', timing: 'missed_class', label: 'A class your child missed', detail: 'In the app only, to the learner and the parent, when the recording is ready.' },
      { key: 'help_hour_enabled', timing: 'help_hour', label: 'The help hour is starting', detail: 'In the app only, to the learners of that online class.' },
      { key: 'assignment_reminders_enabled', timing: 'assignment_reminders', label: 'Assignment and exam reminders', detail: 'To learners, in the app and on the phone, the day before. Nobody who has already handed in or sat the exam is told.' },
      { timing: 'family_fees', label: 'Fee reminders to families', detail: 'On or off is chosen in Finance.' },
      { timing: 'school_fees', label: 'Fee reminders to schools', detail: 'On or off is chosen in Finance. Up to three weeks.' },
    ],
  },
  {
    title: 'Staff',
    description: '',
    rows: [
      {
        key: 'customer_followup_enabled',
        label: 'Unfinished requests',
        detail: 'Reminds the person handling it. The office is told when it is late.',
      },
    ],
  },
  {
    title: 'Parents who have not opened their account',
    description: '',
    rows: [
      {
        key: 'parent_invites_enabled',
        timing: 'parent_invites',
        label: 'Invite them by email',
        detail: 'At most 15 parents a morning, and 3 emails to one parent. Then the office is asked to call.',
      },
    ],
  },
  {
    title: 'Learners',
    description: '',
    rows: [
      {
        key: 'retention_streaks_enabled',
        timing: 'streaks',
        label: 'Practice reminders',
        detail: 'To learners who have not practised today. They can turn it off.',
      },
    ],
  },
  {
    title: 'New programmes and offers',
    description: 'Only for people who said yes to them.',
    rows: [
      {
        key: 'marketing_enabled',
        label: 'All of these',
        detail: 'Off stops everything in this box.',
      },
      {
        key: 'lead_nurture_enabled',
        timing: 'lead_nurture',
        label: 'Emails to interested families',
        detail: 'About once a month, on our programmes.',
      },
      {
        key: 'form_followup_enabled',
        timing: 'form_followup',
        label: 'After a form is filled',
        detail: 'A WhatsApp message after one week, and again after three.',
      },
      {
        key: 'newsletter_auto_publish_enabled',
        label: 'Newsletters set for later',
        detail: 'Sends the ones staff wrote and gave a date.',
      },
    ],
  },
];

type Props = { embedded?: boolean };

export function AutomationControlsPanel({ embedded = false }: Props) {
  const office = useOfficeOptional();
  const notify = office?.notifyOfficeChange;
  const [controls, setControls] = useState<Controls | null>(null);
  const [channels, setChannels] = useState<Channels | null>(null);
  const [week, setWeek] = useState<Week | null>(null);
  const [terms, setTerms] = useState<TermDates[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<keyof Controls | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/admin/automation-controls', { cache: 'no-store' });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Unable to load controls.');
      setControls(json.controls);
      setChannels(json.channels);
      setWeek(json.week ?? null);
      setTerms(json.terms ?? []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load controls.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(key: keyof Controls, next: boolean | number | Partial<Controls['timings']>): Promise<boolean> {
    if (!controls) return false;
    setSaving(key);
    setError('');
    try {
      const response = await fetch('/api/admin/automation-controls', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: next }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Unable to save control.');
      setControls(json.controls);
      setChannels(json.channels);
      notify?.('settings');
      return true;
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save control.');
      return false;
    } finally {
      setSaving(null);
    }
  }

  const here = termWeekOn(terms, watToday());

  return (
    <div className="space-y-6">
      {!embedded && <h1 className="text-xl font-bold text-foreground">Automatic messages</h1>}

      {channels && !channels.whatsappApiApproved ? (
        <section className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-foreground">
          <p className="font-bold">{channels.whatsappApiMode === 'review' ? 'WhatsApp is on trial' : 'WhatsApp cannot send by itself yet'}</p>
          <p className="mt-1">{channels.whatsappApiMode === 'review' ? 'Only the test numbers get automatic WhatsApp messages.' : 'It waits for approval from Meta. Emails and messages in the app go as usual.'}</p>
          <a href={channels.manualWhatsAppUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-emerald-700 px-4 font-semibold text-white">Open our WhatsApp</a>
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-600 dark:text-rose-400">
          {error}
        </p>
      ) : null}
      {loading ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          Loading…
        </div>
      ) : null}

      {!loading && controls ? (
        <section className={`rounded-2xl border p-4 sm:p-5 ${controls.automatic_messages_enabled ? 'border-border bg-card' : 'border-rose-500/40 bg-rose-500/10'}`}>
          <h2 className="font-bold text-foreground">
            {controls.automatic_messages_enabled ? 'Automatic messages are on' : 'All automatic messages are stopped'}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Login codes, receipts, invoices, results and replies always go. Everything else obeys this.
          </p>
          <button
            type="button"
            onClick={() => void save('automatic_messages_enabled', !controls.automatic_messages_enabled)}
            disabled={saving !== null}
            className={`mt-3 min-h-12 w-full touch-manipulation rounded-xl px-5 text-sm font-bold text-white disabled:opacity-50 sm:w-auto ${controls.automatic_messages_enabled ? 'bg-rose-700 hover:bg-rose-800' : 'bg-emerald-700 hover:bg-emerald-800'}`}
          >
            {saving === 'automatic_messages_enabled' ? 'Saving…' : controls.automatic_messages_enabled ? 'Stop all automatic messages' : 'Start automatic messages again'}
          </button>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground">Most messages one person can get in a day</p>
              <p className="text-sm text-muted-foreground">The same message is never sent twice in a day.</p>
            </div>
            <select
              aria-label="Most messages one person can get in a day"
              value={controls.messages_per_person_per_day}
              onChange={(event) => void save('messages_per_person_per_day', Number(event.target.value))}
              disabled={saving !== null}
              className="min-h-11 rounded-xl border border-border bg-background px-4 text-base font-bold text-foreground"
            >
              {LIMITS.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>

          {terms.length > 0 ? (
            <p className="mt-4 text-sm text-foreground">{here ? <>Today is in <b>week {here.week}</b> of {here.term.term_label}.</> : <>Today is a <b>holiday</b>. Messages with chosen weeks wait for the next term.</>}</p>
          ) : null}

          {week ? (
            <p className="mt-4 text-sm text-foreground">
              Last 7 days: <b>{week.sent}</b> sent to <b>{week.people}</b> {week.people === 1 ? 'person' : 'people'}
              {week.most > 0 ? <>, at most <b>{week.most}</b> to one person</> : null}. <b>{week.held}</b> held back.
            </p>
          ) : null}
        </section>
      ) : null}

      {!loading &&
        controls &&
        GROUPS.map((group) => (
          <section key={group.title} className="rounded-2xl border border-border bg-card p-4 sm:p-5">
            <h2 className="font-bold text-foreground">{group.title}</h2>
            {group.description && <p className="mt-1 text-sm text-muted-foreground">{group.description}</p>}
            <div className="mt-4 divide-y divide-border">
              {group.rows.map((row) => {
                const { key: switchKey, timing } = row;
                const on = switchKey ? controls[switchKey] : true;
                const blockedByMarketing =
                  group.title === 'New programmes and offers' &&
                  switchKey !== 'marketing_enabled' &&
                  !controls.marketing_enabled;
                return (
                  <div key={row.label} className="py-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-foreground">{row.label}</p>
                      <p className="text-sm text-muted-foreground">{row.detail}</p>
                      {on && blockedByMarketing ? <p className="mt-1 text-sm font-medium text-amber-900 dark:text-amber-200">Not running. Turn on “All of these” first.</p> : null}
                    </div>
                    {!switchKey && <Link href="/dashboard/finance?workspace=settings" className="inline-flex min-h-11 shrink-0 items-center rounded-xl border border-border px-3 text-sm font-semibold">Finance</Link>}
                    {switchKey && <button
                      type="button"
                      onClick={() => void save(switchKey, !controls[switchKey])}
                      disabled={saving !== null}
                      role="switch"
                      aria-checked={on}
                      aria-label={row.label}
                      className={`min-h-11 min-w-20 shrink-0 touch-manipulation rounded-xl border px-3 py-2 text-sm font-semibold disabled:opacity-50 ${
                        on && !blockedByMarketing
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                          : 'border-border bg-muted text-muted-foreground'
                      }`}
                    >
                      {saving === switchKey ? 'Saving…' : on ? 'On' : 'Off'}
                    </button>}
                  </div>
                  {timing && on && !blockedByMarketing && <MessageTiming message={timing} timing={controls.timings[timing]} terms={terms} on={controls.automatic_messages_enabled} saving={saving === 'timings'} onSave={(next) => save('timings', { [timing]: next })} />}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
    </div>
  );
}
