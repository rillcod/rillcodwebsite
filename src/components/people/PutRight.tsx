'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { PLAIN_BUTTON } from './PeopleList';
import { fetchActionJson } from '@/lib/async-timeout';

const LOGINS = '/dashboard/records';
const LISTS: Array<[string, string, string]> = [
  ['awaitingVerification', 'Payments to check', '/dashboard/prospective-students'],
  ['unonboardedPaid', 'Paid, no login', `${LOGINS}?login=none`],
  ['termPaidNotOnboarded', 'Paid this term, no login', `${LOGINS}?login=none`],
  ['failedEmails', 'Login emails that failed', `${LOGINS}?login=mail_failed`],
  ['studentsNoClass', 'Learners with no class', '/dashboard/students'],
  ['consentPendingReview', 'Consent forms to read', '/dashboard/consent-forms?view=needs_review'],
  ['claimDeliveryFailures24h', 'Parent codes not delivered today', '/dashboard/parent-claims?tab=audit&action=code_delivery_failed'],
  ['claimCompletionFailures24h', 'Parents who could not finish joining today', '/dashboard/parent-claims?tab=audit&action=completion_failed'],
  ['parentsZeroChildren', 'Parents with no child linked', '/dashboard/parent-claims'],
  ['legacyCollisions', 'Old accounts that clash', '/dashboard/parent-claims?tab=links'],
  ['paymentsNoReceipt', 'Payments with no receipt', '/dashboard/finance?workspace=collections&ops=approvals'],
  ['duplicatePaymentInvoices', 'Double invoices', '/dashboard/finance?workspace=invoices&ops=invoices'],
];
type Odd = { id: string; name?: string | null; email?: string | null; role?: string | null };
type Gaps = { total: number; lists: Array<[string, Odd[], boolean]> };
type Outcome = { title: string; lines: string[]; logins: Array<{ name: string; email: string; password: string }>; problems: string[] };

async function call(url: string, method: string, body?: object) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'It did not work. Nothing more was changed.');
  return json;
}
const n = (value: unknown) => Number(value) || 0;

/** Three repairs that look first, say what they will do, and only then do it. */
const REPAIRS: Array<{ label: string; url: string; plan: (p: any) => string | null; none: string; done: (d: any) => string[]; problems: (d: any) => string[] }> = [
  {
    label: 'Finish half-done registrations', url: '/api/admin/backfill-onboarding', none: 'Nothing to finish.',
    plan: (p) => {
      const r = p.report ?? {};
      return ['Finish these registrations?', '',
        `Online school: ${p.canonicalSchoolName ?? ''}`,
        `Double online schools to join: ${(r.duplicateSchoolsMerged ?? []).length} (${(r.duplicateSchoolsMerged ?? []).reduce((sum: number, d: any) => sum + n(d.studentsMoved) + n(d.usersMoved), 0)} people move)`,
        `Learners with no school to fix: ${n(r.schoollessStudentsFixed)}`, `Learners to put on a course: ${n(r.studentsEnrolled)}`, `Summer learners to give a class: ${n(r.summerClassesAssigned)}`,
        `Parent accounts to make: ${n(r.parentAccountsCreated)}`, `Parents to join to children: ${n(r.parentLinksCreated)}`,
        ...(r.legacyCollisionsSkipped ? [`Left alone because the email is shared: ${r.legacyCollisionsSkipped}`] : [])].join('\n');
    },
    done: (d) => { const r = d.report ?? {}; return [`${(r.duplicateSchoolsMerged ?? []).length} double schools joined`, `${n(r.schoollessStudentsFixed)} learners given a school`, `${n(r.studentsEnrolled)} put on a course`, `${n(r.summerClassesAssigned)} given a class`, `${n(r.parentLinksCreated)} parents joined`]; },
    problems: (d) => (d.report?.errors ?? []).map(String),
  },
  {
    label: 'Join old parent accounts', url: '/api/admin/migrate-legacy-parents', none: 'No old shared accounts found.',
    plan: (p) => (n(p.report?.candidates) ? `Split ${p.report.candidates} old shared accounts into a parent account and a learner account?\n\nThe learner gets a new @rillcod.com login. The parent keeps the old email, and the two are joined.` : null),
    done: (d) => [`${n(d.report?.migrated)} families done`, ...(d.report?.skipped ? [`${d.report.skipped} left for you to look at`] : [])],
    problems: (d) => (d.report?.errors ?? []).map(String),
  },
  {
    label: 'Join double learners', url: '/api/admin/merge-duplicate-students', none: 'No double learners found.',
    plan: (p) => (n(p.duplicateGroups) ? `Join ${p.duplicateRows} double records for ${p.duplicateGroups} children?\n\nThe oldest account stays. Work, attendance, grades and parents move to it. Extra logins are switched off and the double records go.` : null),
    done: (d) => [`${n(d.merged)} double records joined for ${n(d.duplicateGroups)} children`, `${n(d.loginsDeactivated)} extra logins switched off`],
    problems: (d) => (d.errors ?? []).map(String),
  },
];

/** Everything about logins and accounts that needs a person, in one box. Admin only. */
export function PutRight({ onRemove, onChanged }: { onRemove: (person: Odd) => Promise<boolean>; onChanged: () => void }) {
  const [health, setHealth] = useState<Record<string, number> | null>(null);
  const [gaps, setGaps] = useState<Gaps | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const check = useCallback(async () => {
    const [a, b] = await Promise.allSettled([
      fetchActionJson<{ health: Record<string, number>; error: string }>('/api/admin/onboarding-health').then(({ response, data }) => { if (!response.ok || !data.health) throw new Error('failed'); setHealth(data.health); }),
      fetch('/api/admin/sync-users', { cache: 'no-store' }).then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error('failed');
        const d = json.details ?? {};
        setGaps({
          total: Object.values((json.gaps ?? {}) as Record<string, number>).reduce((sum, value) => sum + value, 0),
          lists: [['Logins with no account', d.auth_without_portal ?? [], false], ['Account and login do not match', d.id_mismatches ?? [], true], ['Accounts with no login', d.portal_needing_auth ?? [], true]],
        });
      }),
    ]);
    setFailed([...(a.status === 'rejected' ? ['registrations'] : []), ...(b.status === 'rejected' ? ['accounts'] : [])]);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the server once, then sets what it said
  useEffect(() => { void check(); }, [check]);

  async function work(name: string, job: () => Promise<Outcome | null>) {
    setBusy(name);
    try {
      const result = await job();
      if (!result) return;
      setOutcome(result);
      onChanged();
      await check();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'It did not work.');
    } finally { setBusy(''); }
  }
  const repair = (r: (typeof REPAIRS)[number]) => work(r.label, async () => {
    const plan = r.plan(await call(r.url, 'POST', { dryRun: true }));
    if (!plan) { toast.info(r.none); return null; }
    if (!confirm(plan)) return null;
    const data = await call(r.url, 'POST', { dryRun: false });
    return { title: data.partial ? `${r.label}: part done` : `${r.label}: done`, lines: r.done(data), logins: [], problems: r.problems(data) };
  });
  const sync = () => work('sync', async () => {
    if (!confirm('Make missing logins for approved learners and schools, and join accounts that do not match their login?')) return null;
    const data = await call('/api/admin/sync-users', 'POST');
    const s = data.summary ?? {};
    return {
      title: data.partial ? 'Accounts and logins: part done' : 'Accounts and logins: done', logins: data.credentials ?? [], problems: data.errors ?? [],
      lines: [`${n(s.students_fixed)} learners fixed`, `${n(s.schools_fixed)} schools fixed`, `${n(s.portal_auth_created)} logins made`, `${n(s.portal_rows_created)} accounts made`, `${n(s.id_mismatches_fixed)} joined to the right login`],
    };
  });
  const clearUnused = () => work('clear', async () => {
    if (window.prompt('This deletes for good any learner record that has no login and no results. Anyone with results, and all staff, schools and parents, are kept.\n\nType DELETE ORPHANS to go on:') !== 'DELETE ORPHANS') return null;
    const data = await call('/api/admin/sync-users', 'DELETE');
    return { title: 'Unused learner records', lines: [`${n(data.deleted)} deleted`, `${n(data.skipped)} kept`], logins: [], problems: data.skipped_list ?? [] };
  });

  const waiting = LISTS.filter(([key]) => (health?.[key] ?? 0) > 0);
  const total = (gaps?.total ?? 0) + Object.values(health ?? {}).reduce((sum, value) => sum + value, 0);
  return (
    <details className="rounded-2xl border border-border bg-card">
      <summary className="flex min-h-12 cursor-pointer items-center px-4 text-sm font-semibold text-foreground">Things to put right{failed.length ? ' (could not check)' : total ? ` (${total})` : ''}</summary>
      <div className="space-y-4 border-t border-border p-4 text-sm">
        {failed.length > 0 && <p role="alert" className="flex flex-wrap items-center gap-3 text-foreground">We could not check {failed.join(' and ')}. Nothing was changed.<button type="button" onClick={() => void check()} className={PLAIN_BUTTON}>Try again</button></p>}
        {!failed.length && health && gaps && total === 0 && <p className="text-muted-foreground">Nothing needs you now.</p>}
        {outcome && (
          <div role="status" className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-foreground">
            <p className="font-bold">{outcome.title}</p>
            <p>{outcome.lines.join(' · ')}</p>
            {outcome.logins.length > 0 && <div><p className="font-semibold">New logins to share now. They are not shown again.</p><ul className="max-h-60 select-all overflow-y-auto">{outcome.logins.map((c) => <li key={c.email} className="break-all">{c.name}: {c.email} / <span className="font-mono font-bold">{c.password}</span></li>)}</ul></div>}
            {outcome.problems.length > 0 && <div><p className="font-semibold">Still to look at</p><ul className="max-h-60 list-disc overflow-y-auto pl-5">{outcome.problems.map((p, i) => <li key={i} className="break-words">{p}</li>)}</ul></div>}
            <button type="button" className={PLAIN_BUTTON} onClick={() => setOutcome(null)}>Close</button>
          </div>
        )}
        {waiting.length > 0 && <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {waiting.map(([key, label, href]) => <li key={key}>{href.startsWith(LOGINS)
            // The same page, so it must open afresh to take the filter.
            ? <a href={href} className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border px-3 font-semibold text-foreground hover:bg-muted">{label}<span className="text-amber-900 dark:text-amber-300">{health?.[key]}</span></a>
            : <Link href={href} className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border px-3 font-semibold text-foreground hover:bg-muted">{label}<span className="text-amber-900 dark:text-amber-300">{health?.[key]}</span></Link>}</li>)}
        </ul>}
        {gaps?.lists.map(([title, list, removable]) => list.length > 0 && (
          <div key={title}>
            <h2 className="font-bold text-foreground">{title} ({list.length})</h2>
            <ul className="mt-1 divide-y divide-border">{list.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0 break-all text-foreground">{[p.name || p.email, p.role].filter(Boolean).join(' · ')}</span>
                {removable && <button type="button" className={PLAIN_BUTTON} onClick={() => void onRemove(p).then((ok) => { if (ok) void check(); })}>Remove and keep records</button>}
              </li>
            ))}</ul>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          {REPAIRS.map((r) => <button key={r.url} type="button" disabled={Boolean(busy)} onClick={() => void repair(r)} className={PLAIN_BUTTON}>{busy === r.label ? 'Working…' : r.label}</button>)}
          <button type="button" disabled={Boolean(busy)} onClick={() => void sync()} className={PLAIN_BUTTON}>{busy === 'sync' ? 'Working…' : 'Repair accounts and logins'}</button>
          <button type="button" disabled={Boolean(busy)} onClick={() => void clearUnused()} className={`${PLAIN_BUTTON} text-rose-800 dark:text-rose-300`}>{busy === 'clear' ? 'Working…' : 'Clear unused learner records'}</button>
        </div>
      </div>
    </details>
  );
}
