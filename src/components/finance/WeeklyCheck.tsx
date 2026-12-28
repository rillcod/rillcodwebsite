'use client';

/**
 * The weekly check. One screen, read once a week by whoever owns the business.
 * Three numbers, what to do about them, and the schools behind them.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  SMALL_SCHOOL,
  type CheckAction,
  type CheckTargets,
  type SchoolCheck,
  type WeeklyCheck as Check,
} from '@/lib/finance/weekly-check';

type Data = {
  today: string;
  week: { from: string; to: string };
  term: { key: string; term_label: string; academic_year: string };
  terms: Array<{ key: string; label: string }>;
  targets: CheckTargets;
  received: number;
  owners: Array<{ id: string; contact_name: string; content: string; created_at: string }>;
  check: Check;
  actions: CheckAction[];
  schoolNames: string[];
};

const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-NG')}`;
const count = (n: number) => n.toLocaleString('en-NG');
const day = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const FIELD =
  'w-full min-h-11 px-3 rounded-xl border border-border bg-background text-base sm:text-sm text-foreground focus:outline-none focus:border-primary';

export default function WeeklyCheck() {
  const [term, setTerm] = useState('');
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [school, setSchool] = useState('');
  const [note, setNote] = useState('');
  const [metOn, setMetOn] = useState('');
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Record<keyof CheckTargets, string> | null>(null);

  const load = useCallback(async (key: string, signal?: AbortSignal) => {
    try {
      const res = await fetch(`/api/finance/weekly-check${key ? `?term=${encodeURIComponent(key)}` : ''}`, {
        cache: 'no-store',
        signal,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'The numbers could not be loaded.');
      setData(json);
      setError('');
    } catch (e) {
      if (signal?.aborted) return;
      setError(e instanceof Error ? e.message : 'The numbers could not be loaded.');
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    void load(term, ctrl.signal);
    return () => ctrl.abort();
  }, [term, load]);

  async function send(url: string, init: RequestInit, done: string): Promise<boolean> {
    setSaving(true);
    try {
      const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'That could not be saved.');
      toast.success(done);
      await load(term);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'That could not be saved.');
      return false;
    } finally {
      setSaving(false);
    }
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-700 dark:text-rose-300">
        <p className="font-semibold">{error}</p>
        <button type="button" onClick={() => void load(term)} className="mt-2 min-h-11 font-bold text-primary">
          Try again
        </button>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex items-center justify-center gap-3 py-24 text-sm text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" /> Adding up this week…
      </div>
    );
  }

  const { check, targets } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-foreground">Weekly check</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {day(data.week.from)} to {day(data.week.to)}
          </p>
        </div>
        <select
          aria-label="Term"
          value={data.term.key}
          onChange={(e) => {
            setDraft(null);
            setTerm(e.target.value);
          }}
          className={`${FIELD} sm:w-auto`}
        >
          {data.terms.map((t) => (
            <option key={t.key} value={t.key}>{t.label}</option>
          ))}
        </select>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Figure
          label="Learners paid for this term"
          value={count(check.paidLearners)}
          goal={`Target ${count(targets.learners)}`}
          share={check.paidLearners / targets.learners}
          foot={`${count(check.learners)} learners are at your schools`}
        />
        <Figure
          label="Schools still owe"
          value={naira(check.owed)}
          goal={check.overdue > 0 ? `${naira(check.overdue)} is late` : 'Nothing is late'}
          late={check.overdue > 0}
          foot={`${naira(data.received)} came in this term, target ${naira(targets.received)}`}
        />
        <Figure
          label="Owners met in the last 7 days"
          value={count(data.owners.length)}
          goal={`Target ${count(targets.owners)}`}
          share={data.owners.length / targets.owners}
          foot="Each visit can become a new school"
        />
      </div>

      {data.actions.length > 0 && (
        <section className="rounded-2xl border border-border bg-card">
          <h3 className="px-4 pt-4 text-sm font-black text-foreground">Do these first</h3>
          <ol className="divide-y divide-border">
            {data.actions.map((a, i) => (
              <li key={a.title}>
                <Link href={a.href} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-black text-primary-foreground">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-foreground">{a.title}</span>
                    <span className="block text-sm text-muted-foreground">{a.detail}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <h3 className="text-sm font-black text-foreground">I met a school owner</h3>
        <form
          className="grid gap-2 sm:grid-cols-[1.2fr_1.6fr_auto_auto]"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await send(
              '/api/finance/weekly-check',
              { method: 'POST', body: JSON.stringify({ school, note, met_on: metOn || data.today }) },
              'Meeting saved',
            );
            if (ok) {
              setSchool('');
              setNote('');
              setMetOn('');
            }
          }}
        >
          <input className={FIELD} list="weekly-schools" aria-label="School" placeholder="School name" value={school} onChange={(e) => setSchool(e.target.value)} />
          <datalist id="weekly-schools">
            {data.schoolNames.map((n) => <option key={n} value={n} />)}
          </datalist>
          <input className={FIELD} aria-label="What was agreed" placeholder="What was agreed (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <input className={FIELD} type="date" aria-label="Day" max={data.today} value={metOn || data.today} onChange={(e) => setMetOn(e.target.value)} />
          <button type="submit" disabled={saving || !school.trim()} className="min-h-11 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground disabled:opacity-50">
            Save
          </button>
        </form>
        {data.owners.length > 0 && (
          <ul className="divide-y divide-border">
            {data.owners.map((o) => (
              <li key={o.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <b className="text-foreground">{o.contact_name}</b>
                  <span className="text-muted-foreground"> · {day(o.created_at)} · {o.content}</span>
                </span>
                <button
                  type="button"
                  disabled={saving}
                  aria-label={`Remove the meeting with ${o.contact_name}`}
                  onClick={() => void send(`/api/finance/weekly-check?id=${o.id}`, { method: 'DELETE' }, 'Meeting removed')}
                  className="min-h-11 shrink-0 px-2 text-xs font-bold text-muted-foreground hover:text-foreground"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card">
        <div className="px-4 pt-4">
          <h3 className="text-sm font-black text-foreground">School by school</h3>
          <p className="text-sm text-muted-foreground">
            A visit needs about {SMALL_SCHOOL} paying learners to cover its cost. The ones owing most come first.
          </p>
        </div>
        <ul className="mt-2 divide-y divide-border">
          {check.schools.map((s) => <SchoolRow key={s.id} s={s} />)}
        </ul>
      </section>

      <div className="text-sm">
        {draft ? (
          <form
            className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await send(
                '/api/finance/weekly-check',
                { method: 'PUT', body: JSON.stringify({ term: data.term.key, targets: draft }) },
                'Targets saved',
              );
              if (ok) setDraft(null);
            }}
          >
            {([
              ['learners', 'Learners paid for'],
              ['received', 'Money to come in (₦)'],
              ['owners', 'Owners to meet each week'],
            ] as const).map(([k, label]) => (
              <label key={k} className="space-y-1 font-semibold text-foreground">
                <span className="block">{label}</span>
                <input className={FIELD} inputMode="numeric" value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value.replace(/\D/g, '') })} />
              </label>
            ))}
            <div className="flex gap-2 sm:col-span-3">
              <button type="submit" disabled={saving} className="min-h-11 rounded-xl bg-primary px-5 font-bold text-primary-foreground disabled:opacity-50">Save targets</button>
              <button type="button" onClick={() => setDraft(null)} className="min-h-11 rounded-xl border border-border px-4 font-bold text-foreground">Cancel</button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className="min-h-11 font-bold text-primary hover:underline"
            onClick={() => setDraft({ learners: String(targets.learners), received: String(targets.received), owners: String(targets.owners) })}
          >
            Change the targets for {data.term.term_label}
          </button>
        )}
      </div>
    </div>
  );
}

function Figure({ label, value, goal, foot, share, late }: {
  label: string; value: string; goal: string; foot: string; share?: number; late?: boolean;
}) {
  const reached = share != null && share >= 1;
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <p className="text-sm font-semibold text-muted-foreground">{label}</p>
      <p className="mt-1 text-3xl font-black tabular-nums text-foreground">{value}</p>
      <p className={`mt-1 text-sm font-bold ${late ? 'text-rose-700 dark:text-rose-300' : reached ? 'text-emerald-700 dark:text-emerald-300' : 'text-foreground'}`}>
        {goal}{reached ? ', reached' : ''}
      </p>
      {share != null && (
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className={`h-full rounded-full ${reached ? 'bg-emerald-600' : 'bg-primary'}`} style={{ width: `${Math.min(100, Math.max(0, share * 100))}%` }} />
        </div>
      )}
      <p className="mt-2 text-sm text-muted-foreground">{foot}</p>
    </div>
  );
}

function SchoolRow({ s }: { s: SchoolCheck }) {
  const notes: string[] = [];
  if (s.learners > 0 && s.billed === 0) notes.push('No bill for this term');
  if (s.learners === 0 && s.billed > 0) notes.push('Billed, but its learners are not in the app');
  if (s.learners > 0 && s.learners < SMALL_SCHOOL) notes.push(`Only ${s.learners} learner${s.learners === 1 ? '' : 's'}`);
  if (s.register > s.paid) notes.push(`${s.register} families are marked paid on the register`);
  return (
    <li className="px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-bold text-foreground">{s.name}</p>
          <p className="text-sm tabular-nums text-muted-foreground">
            {count(s.learners)} learner{s.learners === 1 ? '' : 's'} · {s.billed > 0 ? `${count(s.paid)} of ${count(s.billed)} paid for` : 'none paid for'}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-sm font-black tabular-nums text-foreground">{s.owed > 0 ? naira(s.owed) : 'Owes nothing'}</p>
          {s.overdue > 0 && <p className="text-xs font-bold text-rose-700 dark:text-rose-300">Late</p>}
        </div>
      </div>
      {notes.length > 0 && <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">{notes.join(' · ')}</p>}
    </li>
  );
}
