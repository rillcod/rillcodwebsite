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
    description: 'Choose what they get, in which weeks of the term, and on which day.',
    rows: [
      { key: 'parent_update_enabled', timing: 'parent_update', label: 'How your child is doing', detail: 'Lessons, homework and attendance of the last 30 days, by email.' },
      { key: 'week_done_enabled', timing: 'week_done', label: 'Your child finished a week', detail: 'Goes when the teacher marks that week as taught.' },
      { key: 'assignment_reminders_enabled', timing: 'assignment_reminders', label: 'Assignment reminders', detail: 'To learners, the day before an assignment is due.' },
      { timing: 'family_fees', label: 'Fee reminders to families', detail: 'Turned on or off under Finance controls. Here you choose when.' },
      { timing: 'school_fees', label: 'Fee reminders to schools', detail: 'Turned on or off under Finance controls. Choose up to three weeks.' },
    ],
  },
  {
    title: 'Help customers until the work is finished',
    description: 'Remind staff about open customer work. This does not send marketing.',
    rows: [
      {
        key: 'customer_followup_enabled',
        label: 'Remind staff about unfinished work',
        detail: 'The staff owner is reminded. The admin sees it when it becomes late.',
      },
    ],
  },
  {
    title: 'Parents who have not opened their account',
    description: 'They filled a form or were added by staff, but have never come in.',
    rows: [
      {
        key: 'parent_invites_enabled',
        timing: 'parent_invites',
        label: 'Invite them by email',
        detail: 'At most 15 parents each morning and 3 emails to one parent, days apart. After that, the office is asked to call.',
      },
    ],
  },
  {
    title: 'Following up families',
    description: 'Helpful reminders for existing learners who have allowed them.',
    rows: [
      {
        key: 'retention_streaks_enabled',
        timing: 'streaks',
        label: 'Learning streak reminders',
        detail: 'Prompt opted-in students who have not completed learning activity today.',
      },
    ],
  },
  {
    title: 'Marketing and prospect follow-up',
    description: 'Only people who agreed to marketing receive it. The main switch controls every item below.',
    rows: [
      {
        key: 'marketing_enabled',
        label: 'Main marketing switch',
        detail: 'Stop or allow all automated nurture and scheduled newsletter publishing.',
      },
      {
        key: 'lead_nurture_enabled',
        timing: 'lead_nurture',
        label: 'Emails to interested families',
        detail: 'Friendly monthly-paced emails about programmes (Summer School, Young Innovators, Teen Developers).',
      },
      {
        key: 'form_followup_enabled',
        timing: 'form_followup',
        label: 'Form follow-up (WhatsApp)',
        detail: 'Consent-aware WhatsApp check-ins at week 1 and week 3 — not daily.',
      },
      {
        key: 'newsletter_auto_publish_enabled',
        label: 'Scheduled newsletter publishing',
        detail: 'Publish only newsletters already prepared, targeted, and scheduled by staff.',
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
      {!embedded ? (
        <header>
          <p className="text-xs font-black uppercase tracking-[0.2em] text-primary">Administration</p>
          <h1 className="text-2xl font-black text-foreground">Automatic work settings</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Choose what the office may do automatically. The external schedule can start a check, but it cannot bypass a
            switch that is off.
          </p>
        </header>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <p className="text-sm text-muted-foreground">
            Choose what the office may do automatically. A schedule cannot bypass a switch that is off.
          </p>
          <Link
            href="/dashboard/finance?workspace=settings"
            className="inline-flex min-h-11 touch-manipulation items-center rounded-xl border border-border px-4 py-2 text-sm font-bold"
          >
            Finance controls
          </Link>
        </div>
      )}

      {channels && !channels.whatsappApiApproved ? (
        <section className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5">
          <h2 className="font-black text-foreground">
            {channels.whatsappApiMode === 'review' ? 'WhatsApp Meta review mode' : 'WhatsApp API safely paused'}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {channels.whatsappApiMode === 'review'
              ? 'Only phone numbers listed for Meta review can receive API test messages. Customer cron and outbox delivery remain paused.'
              : 'Facebook/Meta approval is still pending. Automatic WhatsApp API sends are held safely; in-app work and approved email continue normally.'}
          </p>
          <a
            href={channels.manualWhatsAppUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex min-h-11 touch-manipulation items-center rounded-xl bg-emerald-700 px-4 py-2 text-sm font-black text-white"
          >
            Open manual WhatsApp: 08116600091
          </a>
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-600 dark:text-rose-400">
          {error}
        </p>
      ) : null}
      {loading ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          Loading controls...
        </div>
      ) : null}

      {!loading && controls ? (
        <section className={`rounded-2xl border p-4 sm:p-5 ${controls.automatic_messages_enabled ? 'border-border bg-card' : 'border-rose-500/40 bg-rose-500/10'}`}>
          <h2 className="font-black text-foreground">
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
            <h2 className="font-black text-foreground">{group.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{group.description}</p>
            <div className="mt-4 divide-y divide-border">
              {group.rows.map((row) => {
                const { key: switchKey, timing } = row;
                const on = switchKey ? controls[switchKey] : true;
                const blockedByMarketing =
                  group.title === 'Marketing and prospect follow-up' &&
                  switchKey !== 'marketing_enabled' &&
                  !controls.marketing_enabled;
                return (
                  <div key={row.label} className="py-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-foreground">{row.label}</p>
                      <p className="text-sm text-muted-foreground">{row.detail}</p>
                      {on && blockedByMarketing ? <p className="mt-1 text-sm font-medium text-amber-900 dark:text-amber-200">Not running. Turn on the main marketing switch first.</p> : null}
                    </div>
                    {switchKey && <button
                      type="button"
                      onClick={() => void save(switchKey, !controls[switchKey])}
                      disabled={saving !== null}
                      role="switch"
                      aria-checked={on}
                      aria-label={row.label}
                      className={`min-h-11 min-w-20 shrink-0 touch-manipulation rounded-xl border px-3 py-2 text-sm font-semibold disabled:opacity-50 ${
                        on && !blockedByMarketing
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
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
