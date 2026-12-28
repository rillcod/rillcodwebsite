'use client';

import { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { useOfficeOptional, useOfficeReload } from './OfficeContext';
import { PLAIN_BUTTON } from '@/components/people/PeopleList';
import { cronLabel } from '@/lib/operations/cron-registry';
import { cronHealthCode } from '@/lib/operations/health-state';

type HealthRow = {
  job_name: string;
  job_label?: string;
  schedule?: string;
  purpose?: string;
  trigger?: string;
  expected_interval_minutes: number;
  last_finished_at: string | null;
  last_success_at: string | null;
  next_expected_at: string | null;
  last_status_code: number | null;
  last_duration_ms: number | null;
  last_error: string | null;
  consecutive_failures: number;
};
type DeadLetter = {
  id: string;
  source: string;
  job_type: string;
  error: string;
  attempts: number;
  retry_count: number;
  status: string;
  created_at: string;
  can_retry: boolean;
};
type RunRow = {
  id: string;
  job_name: string;
  success: boolean;
  status_code: number | null;
  duration_ms: number;
  error: string | null;
  created_at: string;
};
type FinanceFailure = {
  id: string;
  stream: string;
  action: string;
  entity_id: string | null;
  channel: string | null;
  status: string;
  error: string | null;
  created_at: string;
};
type GenerationIncident = {
  planId: string;
  className: string | null;
  courseTitle: string | null;
  type: string;
  failures: number;
  generatedAt: string | null;
};

/** Finished work sitting behind the approval gate. */
type WaitingRow = {
  key: string;
  label: string;
  detail: string;
  /** null when the count could not be read — shown as unknown, never as zero. */
  count: number | null;
  href: string;
};

/** One row per job the dispatcher tried to start, with what came back. */
type FanoutSummary = {
  children: Array<{ job: string; status: string; host: string; at: string | null }>;
  failing: Array<{ job: string; status: string; host: string; at: string | null }>;
  /** Nothing was reached at all — the dispatcher is broken, not the jobs. */
  allUnreachable: boolean;
};

type TrafficProtection = {
  api_mutation_rate_limit_enabled: boolean;
  api_mutation_requests_per_window: number;
  api_mutation_window_seconds: number;
  sharedStoreConfigured: boolean;
  api_origin_guard_mode: 'off' | 'observe' | 'enforce';
};

type SecurityObservations = {
  available: boolean;
  last24Hours: number;
  latestAt: string | null;
  topDirectives: Array<{ directive: string; count: number }>;
};

// Labels live in the cron registry alongside the schedule, so a new job is named once.
const friendlyJob = cronLabel;

function healthState(row: HealthRow) {
  const code = cronHealthCode(row);
  if (code === 'failing') return { label: 'Not working', cls: 'text-rose-600 dark:text-rose-400 bg-rose-500/10 border-rose-500/30' };
  if (code === 'never_run') return { label: 'Has not run yet', cls: 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/30' };
  if (code === 'late') {
    return { label: 'Late', cls: 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/30' };
  }
  return { label: 'Working', cls: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30' };
}

function friendlyOperationalName(value: string): string {
  const words = value.replace(/[-_.]+/g, ' ').trim();
  return words ? words.replace(/\b\w/g, (letter) => letter.toUpperCase()) : 'Automated work';
}

const howOften = (minutes: number) =>
  minutes < 60 ? `Every ${minutes} minutes` : minutes === 60 ? 'Every hour' : minutes < 1440 ? `Every ${Math.round(minutes / 60)} hours` : minutes === 1440 ? 'Every day' : minutes < 40320 ? `Every ${Math.round(minutes / 1440)} days` : 'Every month';

type Props = { embedded?: boolean };

export function OperationsHealthPanel({ embedded = false }: Props) {
  const office = useOfficeOptional();
  const notify = office?.notifyOfficeChange;
  const [health, setHealth] = useState<HealthRow[]>([]);
  const [deadLetters, setDeadLetters] = useState<DeadLetter[]>([]);
  const [history, setHistory] = useState<RunRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [financeFailures, setFinanceFailures] = useState<FinanceFailure[]>([]);
  const [generationIncidents, setGenerationIncidents] = useState<GenerationIncident[]>([]);
  const [fanout, setFanout] = useState<FanoutSummary | null>(null);
  const [waiting, setWaiting] = useState<WaitingRow[]>([]);
  const [trafficProtection, setTrafficProtection] = useState<TrafficProtection | null>(null);
  const [securityObservations, setSecurityObservations] = useState<SecurityObservations | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/admin/operations-health', { cache: 'no-store' });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Unable to load operations health.');
      setHealth(json.health ?? []);
      setDeadLetters(json.deadLetters ?? []);
      setHistory(json.history ?? []);
      setFinanceFailures(json.financeFailures ?? []);
      setGenerationIncidents(json.generationIncidents ?? []);
      setFanout(json.fanout ?? null);
      setWaiting(json.waiting ?? []);
      setTrafficProtection(json.trafficProtection ?? null);
      setSecurityObservations(json.securityObservations ?? null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load operations health.');
    } finally {
      setLoading(false);
    }
  }, []);

  useOfficeReload(['health', 'settings', 'inbox', 'newsletters'], load);

  async function act(payload: Record<string, string>) {
    if (payload.action === 'run_now') {
      const label = friendlyJob(payload.jobName || 'scheduled job');
      if (!window.confirm(`Do “${label}” now?\n\nIt is real work and may send messages. It cannot run twice at the same time.`)) return;
    }
    if (payload.action === 'close_old_emails' && !window.confirm('Close every email older than a day that was never sent?\n\nThey will not be sent.')) return;
    const key = payload.id || payload.jobName || payload.action;
    setBusy(key);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/admin/operations-health', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Action failed.');
      setNotice(json.warning || (payload.action === 'run_now' ? 'Done.' : 'Saved.'));
      await load();
      notify?.('health');
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Action failed.');
    } finally {
      setBusy('');
    }
  }

  const totals = useMemo(() => {
    const states = health.map(healthState);
    return {
      healthy: states.filter((s) => s.label === 'Working').length,
      attention:
        states.filter((s) => s.label !== 'Working').length
        + (fanout?.failing.length ?? 0)
        + financeFailures.length
        + generationIncidents.length,
      dead: deadLetters.length,
      jobs: health.length,
    };
  }, [health, deadLetters, fanout, financeFailures, generationIncidents]);

  // What needs a person comes first; the rest stays folded away.
  const troubled = health.filter((row) => healthState(row).label !== 'Working');
  const jobRow = (row: HealthRow) => {
    const state = healthState(row);
    return (
      <div key={row.job_name} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-bold">{friendlyJob(row.job_name)}</p>
            <span className={`rounded-full border px-2 py-0.5 text-xs font-bold ${state.cls}`}>
              {state.label}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {howOften(row.expected_interval_minutes)}. Last done: {row.last_finished_at ? new Date(row.last_finished_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'not yet'}
          </p>
          {row.last_error ? <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">What went wrong: {row.last_error}</p> : null}
        </div>
        <button
          type="button"
          disabled={busy === row.job_name}
          onClick={() => void act({ action: 'run_now', jobName: row.job_name })}
          className="min-h-11 touch-manipulation rounded-xl border border-primary px-4 py-2 text-xs font-bold text-primary hover:bg-primary hover:text-white transition-all disabled:opacity-50 cursor-pointer"
        >
          {busy === row.job_name ? 'Working…' : 'Do it now'}
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        {!embedded ? <h1 className="text-xl font-bold text-foreground">System check</h1> : <p className="text-sm text-muted-foreground">Green means leave it alone.</p>}
        <button type="button" onClick={() => void load()} className={PLAIN_BUTTON}>Check again</button>
      </div>

      {error ? (
        <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-600 dark:text-rose-400">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-700 dark:text-emerald-300">
          {notice}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {(
          [
            ['Need you', totals.attention, totals.attention ? 'border-rose-500/40 bg-rose-500/10' : 'border-emerald-500/40 bg-emerald-500/10'],
            ['Messages that failed', totals.dead, totals.dead ? 'border-rose-500/40 bg-rose-500/10' : 'border-emerald-500/40 bg-emerald-500/10'],
            [`Working well, of ${totals.jobs}`, totals.healthy, 'border-emerald-500/40 bg-emerald-500/10'],
          ] as const
        ).map(([label, value, tone]) => (
          <div key={label} className={`rounded-2xl border p-4 ${tone}`}>
            <p className="text-2xl font-bold tabular-nums sm:text-3xl">{loading && !health.length ? '…' : value}</p>
            <p className="mt-1 text-sm">{label}</p>
          </div>
        ))}
      </div>

      {/*
        Placed above the machine panels on purpose. Everything below this is the
        system reporting on itself; this is the only part that cannot fix itself,
        because each row is finished work waiting on a person. It stayed
        invisible precisely because nothing here was broken — 82 progress
        reports sat scored and unpublished, the oldest four months old, while
        every panel on this page read green.
      */}
      {waiting.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-amber-500/40 bg-amber-500/5">
          <div className="border-b border-amber-500/30 p-5">
            <h2 className="font-bold text-amber-900 dark:text-amber-200">Waiting on you</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Finished work that families cannot see until you release it.
            </p>
          </div>
          <div className="divide-y divide-amber-500/20">
            {waiting.map((row) => (
              <Link
                key={row.key}
                href={row.href}
                className="flex items-center justify-between gap-4 p-4 transition-colors hover:bg-amber-500/10 focus-visible:bg-amber-500/10 focus-visible:outline-none"
              >
                <div className="min-w-0">
                  <p className="font-bold">{row.label}</p>
                  <p className="text-xs text-muted-foreground">{row.detail}</p>
                </div>
                <span className="shrink-0 text-2xl font-bold tabular-nums text-amber-900 dark:text-amber-200">
                  {row.count ?? '—'}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/*
        Nine jobs are not on the scheduler at all — another job calls them. The
        dispatcher recorded every result and nothing showed it, so when it began
        failing, those jobs simply stopped and the panel stayed green: a job that
        is never invoked never records a failure, it only grows an old
        last_success_at, which reads as quiet rather than broken.
      */}
      {fanout && fanout.failing.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-red-500/40 bg-red-500/5">
          <div className="border-b border-red-500/30 p-5">
            <h2 className="font-bold text-red-800 dark:text-red-300">
              {fanout.allUnreachable
                ? 'Automatic work is not starting at all'
                : `${fanout.failing.length} automatic ${fanout.failing.length === 1 ? 'job' : 'jobs'} did not start`}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {fanout.allUnreachable
                ? 'None of these ran. The part that starts them has stopped.'
                : 'Another job starts these.'}
            </p>
          </div>
          <div className="divide-y divide-red-500/20">
            {fanout.failing.map((child) => (
              <div key={`${child.host}-${child.job}`} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-bold">{friendlyJob(child.job)}</p>
                  <p className="text-xs text-muted-foreground">Started by {friendlyJob(child.host)}</p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-xs text-red-800 dark:text-red-300">{child.status}</p>
                  {child.at && (
                    <p className="text-xs text-muted-foreground">
                      {new Date(child.at).toLocaleString()}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {deadLetters.length > 0 ? (
      <section className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="border-b border-border p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="font-bold">Messages that did not go out</h2>
            </div>
            <button type="button" disabled={Boolean(busy)} onClick={() => void act({ action: 'close_old_emails' })} className="inline-flex min-h-11 shrink-0 items-center rounded-xl border border-border px-4 py-2 text-sm font-bold disabled:opacity-50">Close the old emails</button>
            <Link
              href="/dashboard/office?workspace=settings&section=templates"
              className="inline-flex min-h-11 shrink-0 items-center rounded-xl border border-border px-4 py-2 text-xs font-bold"
            >
              See the wording
            </Link>
          </div>
        </div>
          <div className="divide-y divide-border">
            {deadLetters.map((row) => (
              <div key={row.id} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                  <p className="font-bold">
                    {friendlyOperationalName(row.job_type)} <span aria-hidden="true">&middot;</span>{' '}
                    {friendlyOperationalName(row.source)}
                  </p>
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{row.error}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Tried {row.attempts + row.retry_count} times. {new Date(row.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {row.can_retry ? (
                    <button
                      type="button"
                      disabled={busy === row.id}
                      onClick={() => void act({ action: 'retry', id: row.id })}
                      className="min-h-11 touch-manipulation rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground disabled:opacity-50"
                    >
                      Send again
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy === row.id}
                    onClick={() => void act({ action: 'resolve', id: row.id })}
                    className="min-h-11 touch-manipulation rounded-lg border border-border px-3 py-2 text-xs font-bold disabled:opacity-50"
                  >
                    Close it
                  </button>
                </div>
              </div>
            ))}
          </div>
      </section>
      ) : null}

      {generationIncidents.length > 0 ? (
      <section className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="border-b border-border p-5">
          <h2 className="font-bold">Lesson content that failed</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Open the plan and make the week again.
          </p>
        </div>
          <div className="divide-y divide-border">
            {generationIncidents.map((row) => (
              <div key={`${row.planId}:${row.type}`} className="p-4">
                <p className="text-sm font-bold">
                  {row.className ?? "A class"}, {row.courseTitle ?? "a course"}: {friendlyOperationalName(row.type)}
                </p>
                <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                  Failed {row.failures} {row.failures === 1 ? "time" : "times"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {row.generatedAt ? `${new Date(row.generatedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}. ` : ""}
                  <a
                    className="hover:text-foreground text-primary font-semibold"
                    href={`/dashboard/lesson-plans/${row.planId}`}
                  >
                    Open plan
                  </a>
                </p>
              </div>
            ))}
          </div>
      </section>
      ) : null}

      {financeFailures.length > 0 ? (
      <section className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="border-b border-border p-5">
          <h2 className="font-bold">Finance messages that failed</h2>
          <p className="mt-1 text-xs text-muted-foreground">The money records are safe. Only the message did not go out.</p>
        </div>
          <div className="divide-y divide-border">
            {financeFailures.map((row) => (
              <div key={row.id} className="p-4">
                <p className="text-sm font-bold">
                  {friendlyOperationalName(row.stream)} <span aria-hidden="true">&middot;</span>{' '}
                  {friendlyOperationalName(row.action)}
                  {row.channel ? ` · ${friendlyOperationalName(row.channel)}` : ''}
                </p>
                <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{row.error || 'No reason was given.'}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {new Date(row.created_at).toLocaleString()}
                  {row.status === 'skipped' ? '. Not being tried again' : '. The system will try again'}
                </p>
              </div>
            ))}
          </div>
      </section>
      ) : null}

      {!loading && !error && !deadLetters.length && !generationIncidents.length && !financeFailures.length ? (
        <p className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-950 dark:text-emerald-100">
          Nothing has failed.
        </p>
      ) : null}

      <section className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="border-b border-border p-4 sm:p-5">
          <h2 className="font-bold">Work the system does by itself</h2>
        </div>
        {loading && !health.length ? (
          <p className="p-5 text-sm text-muted-foreground">Checking…</p>
        ) : (
          <>
            <div className="divide-y divide-border">{troubled.map(jobRow)}</div>
            <details open={!troubled.length && health.length <= 5}>
              <summary className="flex min-h-12 cursor-pointer items-center border-t border-border px-4 text-sm font-semibold sm:px-5">Working normally ({health.length - troubled.length})</summary>
              <div className="divide-y divide-border border-t border-border">{health.filter((row) => !troubled.includes(row)).map(jobRow)}</div>
            </details>
          </>
        )}
      </section>

      <details className="overflow-hidden rounded-2xl border border-border bg-card">
        <summary className="flex min-h-12 cursor-pointer items-center px-4 text-sm font-semibold sm:px-5">Last runs</summary>
        <ul className="divide-y divide-border border-t border-border">
          {history.slice(0, 30).map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm sm:px-5">
              <span className="min-w-0">
                <span className="block break-words font-medium">{friendlyJob(row.job_name)}</span>
                <span className="text-muted-foreground">{new Date(row.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })} · {(row.duration_ms / 1000).toFixed(1)} seconds</span>
              </span>
              <span className={`shrink-0 font-semibold ${row.success ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>{row.success ? 'Done' : `Failed${row.status_code ? ` (${row.status_code})` : ''}`}</span>
            </li>
          ))}
        </ul>
      </details>

      <details className="rounded-2xl border border-border bg-card">
        <summary className="flex min-h-12 cursor-pointer items-center px-4 text-sm font-semibold sm:px-5">App protection</summary>
        <div className="space-y-3 border-t border-border p-3 sm:p-4">
          {trafficProtection ? (
            <section className={`rounded-2xl border p-5 ${
              !trafficProtection.api_mutation_rate_limit_enabled
                ? 'border-amber-500/40 bg-amber-500/5'
                : trafficProtection.sharedStoreConfigured
                  ? 'border-emerald-500/30 bg-emerald-500/5'
                  : 'border-amber-500/40 bg-amber-500/5'
            }`}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="font-bold">Protection from abuse</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {!trafficProtection.api_mutation_rate_limit_enabled
                      ? 'Off. The app still works as usual.'
                      : trafficProtection.sharedStoreConfigured
                        ? `On. One person can save at most ${trafficProtection.api_mutation_requests_per_window} times in ${trafficProtection.api_mutation_window_seconds} seconds on one page.`
                        : 'On, but weaker: the shared counter (Upstash) is not connected.'}
                  </p>
                  <p className="mt-2 text-xs font-bold text-foreground">
                    Requests from other websites: {trafficProtection.api_origin_guard_mode === 'enforce'
                      ? 'Blocked'
                      : trafficProtection.api_origin_guard_mode === 'observe'
                        ? 'Only watched, not blocked'
                        : 'Not checked'}
                  </p>
                </div>
                <Link
                  href="/dashboard/platform-operations?view=lms"
                  className="inline-flex min-h-11 shrink-0 touch-manipulation items-center rounded-xl border border-border px-4 py-2 text-sm font-bold"
                >
                  Change settings
                </Link>
              </div>
            </section>
          ) : null}

          {securityObservations ? (
            <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="font-bold">Warnings from browsers</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {!securityObservations.available
                      ? 'Not set up yet.'
                      : securityObservations.last24Hours === 0
                        ? 'None in the last 24 hours.'
                        : `${securityObservations.last24Hours} in the last 24 hours. Nothing was blocked.`}
                  </p>
                  {securityObservations.topDirectives.length > 0 ? (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Most common: {securityObservations.topDirectives
                        .map((row) => `${row.directive.replace(/-/g, ' ')} (${row.count})`)
                        .join(', ')}
                    </p>
                  ) : null}
                </div>
                {securityObservations.latestAt ? (
                  <span className="shrink-0 text-xs font-bold text-muted-foreground">
                    Latest {new Date(securityObservations.latestAt).toLocaleString()}
                  </span>
                ) : null}
              </div>
            </section>
          ) : null}
        </div>
      </details>
    </div>
  );
}
