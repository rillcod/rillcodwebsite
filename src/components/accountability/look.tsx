import type { ReactNode } from 'react';
import Link from 'next/link';
import type { Figures } from '@/lib/accountability/types';

export const CARD = 'rounded-2xl border border-border bg-card shadow-sm';
export const BTN = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground hover:border-primary/50 disabled:opacity-50';
export const MAIN_BTN = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground hover:opacity-95 disabled:opacity-50';
export const FIELD = 'min-h-11 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm text-foreground';

export const TONE = {
  good: 'text-emerald-700 dark:text-emerald-300',
  warn: 'text-amber-800 dark:text-amber-300',
  bad: 'text-rose-700 dark:text-rose-300',
  plain: 'text-foreground',
} as const;
/** Green is good, amber is waiting, red needs somebody, blue is only a number. */
const TINT: Record<keyof typeof TONE, string> = {
  good: 'border-emerald-500/40 bg-emerald-500/10', warn: 'border-amber-500/40 bg-amber-500/10', bad: 'border-rose-500/40 bg-rose-500/10', plain: 'border-sky-500/40 bg-sky-500/10',
};
export const toneOf = (percent: number): keyof typeof TONE => (percent >= 80 ? 'good' : percent >= 50 ? 'warn' : 'bad');
export const learners = (n: number) => `${n.toLocaleString()} learner${n === 1 ? '' : 's'}`;

export function Section({ title, about, action, children }: { title: string; about?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-foreground">{title}</h2>
          {about && <p className="text-sm text-muted-foreground">{about}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Tile({ value, label, sub, tone = 'plain', href }: { value: ReactNode; label: string; sub?: ReactNode; tone?: keyof typeof TONE; href?: string }) {
  const inside = (
    <>
      <span className={`block text-xl font-bold tabular-nums tracking-tight sm:text-3xl ${TONE[tone]}`}>{value}</span>
      <span className="mt-1 block text-sm font-semibold text-foreground">{label}</span>
      {sub && <span className="mt-0.5 block text-xs text-foreground/80 sm:text-sm">{sub}</span>}
    </>
  );
  return href
    ? <Link href={href} className={`block w-full rounded-2xl border p-3 text-left shadow-sm hover:border-primary sm:p-4 ${TINT[tone]}`}>{inside}</Link>
    : <div className={`rounded-2xl border p-3 shadow-sm sm:p-4 ${TINT[tone]}`}>{inside}</div>;
}

/** One whole, cut into its parts. Each part is drawn to size and written with its number and share. */
export function SplitBar({ of, parts }: { of: number; parts: Array<{ says: string; n: number; fill: string }> }) {
  const shown = parts.filter((p) => p.n > 0);
  return (
    <div>
      <div aria-hidden className="flex h-3 gap-0.5 overflow-hidden rounded bg-muted">{shown.map((p) => <span key={p.says} className={`${p.fill} min-w-1`} style={{ width: `${(p.n / of) * 100}%` }} />)}</div>
      <ul className="mt-2 space-y-1 text-sm text-foreground">
        {shown.map((p) => (
          <li key={p.says} className="flex items-center gap-2"><span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-sm ${p.fill}`} /><span className="min-w-0 flex-1">{p.says}</span><b className="tabular-nums">{p.n.toLocaleString()}</b><span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{Math.round((p.n / of) * 100) || '<1'}%</span></li>
        ))}
      </ul>
    </div>
  );
}

/** Published, waiting and not written, drawn to size and written beside it. The three add up to the learners here. */
export function ResultBar({ f }: { f: Pick<Figures, 'here' | 'published' | 'waiting' | 'none'> & { fresh?: number } }) {
  const parts = [
    { key: 'published', n: f.published, says: 'published', fill: 'bg-emerald-600' },
    { key: 'waiting', n: f.waiting, says: 'written, not published', fill: 'bg-amber-500' },
    { key: 'none', n: f.none, says: 'no result yet', fill: 'bg-rose-500' },
    { key: 'fresh', n: f.fresh ?? 0, says: 'joined after the term, none expected', fill: 'bg-sky-600' },
  ].filter((part) => part.n > 0);
  if (!f.here) return null;
  return (
    <span className="block">
      <span aria-hidden className="flex h-2.5 gap-0.5 overflow-hidden rounded bg-muted">
        {parts.map((part) => <span key={part.key} className={part.fill} style={{ width: `${(part.n / f.here) * 100}%` }} />)}
      </span>
      <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        {parts.map((part) => <span key={part.key} className="inline-flex items-center gap-1.5"><span aria-hidden className={`h-2 w-2 rounded-sm ${part.fill}`} />{part.n} {part.says}</span>)}
      </span>
    </span>
  );
}
