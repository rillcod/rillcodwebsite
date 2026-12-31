'use client';

import type { ReactNode } from 'react';
import { ArrowPathIcon, MagnifyingGlassIcon, PrinterIcon } from '@/lib/icons';

export type PersonRow = {
  id: string; type: string; name: string; email: string; phone?: string; rcCode?: string | null; school: string; klass: string;
  parentLinked?: boolean; parentName?: string | null; siblingCount?: number; familyChildren?: string[];
  login?: 'on' | 'off' | 'none' | null; mail?: 'sent' | 'failed' | null;
  sessionStatus?: 'confirmed_current' | 'carryover_unconfirmed' | 'withdrawn' | null;
  /** From the parent's assessment form. */ startingPoint?: { level: number; tips?: string[] } | null;
};
export type Choice = { value: string; label: string };
/** One filter. `value` is 'all' when it is not in use. */
export type PeopleFilter = { key: string; label: string; value: string; choices: Choice[]; onChange: (value: string) => void; /** What not using it is called. */ all?: string };

const FIELD = 'min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none';
export const PLAIN_BUTTON = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-background px-3 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-40';
export const MAIN_BUTTON = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50';
const PILL = 'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold';
const TYPE: Record<string, string> = {
  Student: 'border-violet-500/30 bg-violet-500/15 text-violet-800 dark:text-violet-200',
  Teacher: 'border-blue-500/30 bg-blue-500/15 text-blue-800 dark:text-blue-200',
  Parent: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200',
  School: 'border-amber-500/30 bg-amber-500/15 text-amber-900 dark:text-amber-200',
  Lead: 'border-sky-500/30 bg-sky-500/15 text-sky-800 dark:text-sky-200',
};
/** What a person's login is doing, in the same words everywhere. */
export const LOGIN_WORD = { on: 'Can log in', off: 'Switched off', none: 'No login yet' } as const;
export const loginTone = (login: 'on' | 'off' | 'none') => (login === 'on' ? 'text-emerald-800 dark:text-emerald-300' : 'text-amber-900 dark:text-amber-300');
const MANY: Record<string, string> = { Admin: 'Office', Student: 'Students', Parent: 'Parents', Teacher: 'Teachers', School: 'Schools', Lead: 'Leads', Prospect: 'Prospects' };

/** Search, who to show, and the filters. What is set stays readable while the box is closed. */
export function PeopleTools({ search, onSearch, kinds, labels = MANY, kind, total, onKind, filters = [], sort = '', sorts = [], onSort = () => {}, onClear, onPrint, printing, count, onRefresh, busy, more, hint = 'Name, card code, phone, parent…' }: {
  search: string; onSearch: (value: string) => void;
  /** How many of each kind; `labels` gives their words. */
  kinds: Record<string, number>; labels?: Record<string, string>; kind: string; total: number; onKind: (value: string) => void;
  filters?: PeopleFilter[]; sort?: string; sorts?: Choice[]; onSort?: (value: string) => void;
  hint?: string; onClear: () => void; onPrint?: () => void; printing?: string; count: number; onRefresh: () => void; busy: boolean; more?: ReactNode;
}) {
  const set = filters.filter((filter) => filter.value !== 'all');
  // A question with one answer is not worth asking.
  const shown = filters.filter((filter) => filter.choices.length > 1 || filter.value !== 'all');
  return (
    <section aria-label="Find people" className="space-y-3 rounded-2xl border border-border bg-card p-3 sm:p-4">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <MagnifyingGlassIcon aria-hidden="true" className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <input type="search" aria-label="Search people" value={search} onChange={(e) => onSearch(e.target.value)} placeholder={hint} className={`${FIELD} min-h-12 pl-10 text-base`} />
        </div>
        <button type="button" aria-label="Refresh" disabled={busy} onClick={onRefresh} className="inline-flex min-h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border text-foreground hover:bg-muted disabled:opacity-50"><ArrowPathIcon aria-hidden="true" className={`h-5 w-5 ${busy ? 'animate-spin' : ''}`} /></button>
        {onPrint && <button type="button" disabled={!count} onClick={onPrint} className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-40"><PrinterIcon aria-hidden="true" className="h-5 w-5" /><span className="max-sm:sr-only">{printing}</span></button>}
      </div>
      {/* One choice is not a choice. */}
      {Object.keys(labels).some((key) => kinds[key]) && <div role="group" aria-label="Who to show" className="flex flex-wrap gap-2">
        {[['all', 'Everyone', total] as const, ...Object.keys(labels).filter((key) => kinds[key]).map((key) => [key, labels[key], kinds[key]] as const)].map(([key, label, n]) => (
          <button key={key} type="button" aria-pressed={kind === key} onClick={() => onKind(key)}
            className={`min-h-11 rounded-full border px-3.5 text-sm font-semibold ${kind === key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground hover:bg-muted'}`}>{label} <span className="tabular-nums opacity-80">{n}</span></button>
        ))}
      </div>}
      {(shown.length > 0 || sorts.length > 0) && <details className="rounded-xl border border-border">
        <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-semibold text-foreground">
          {sorts.length ? 'Filters and order' : 'Filters'}
          <span className="font-normal text-muted-foreground">{[...set.map((filter) => filter.choices.find((choice) => choice.value === filter.value)?.label ?? filter.value), sorts.find((choice) => choice.value === sort)?.label].filter(Boolean).map((word) => ` · ${word}`).join('')}</span>
        </summary>
        <div className="grid gap-3 border-t border-border p-3 sm:grid-cols-2 lg:grid-cols-3">
          {[...shown, ...(sorts.length ? [{ key: 'sort', label: 'Order', value: sort, choices: sorts, onChange: onSort }] : [])].map((filter) => (
            <label key={filter.key} className="space-y-1 text-sm font-semibold text-foreground">{filter.label}
              <select className={`${FIELD} font-normal`} value={filter.value} onChange={(e) => filter.onChange(e.target.value)}>
                {filter.key !== 'sort' && <option value="all">{filter.all ?? 'All'}</option>}
                {filter.choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
              </select>
            </label>
          ))}
        </div>
      </details>}
      {(set.length > 0 || search || kind !== 'all') && <button type="button" onClick={onClear} className="min-h-11 text-sm font-semibold text-primary hover:underline">Clear search and filters</button>}
      {more}
    </section>
  );
}

/** One list for phone and computer. A tap on the name opens everything about that person. */
export function PeopleList({ rows, picked, onPick, onPickAll, allPicked, total, onOpen, onCopy, copied, empty, password, accountsOnly = false }: {
  rows: PersonRow[]; picked: (row: PersonRow) => boolean; onPick: (row: PersonRow) => void;
  onPickAll: () => void; allPicked: boolean; total: number;
  onOpen: (row: PersonRow) => void; onCopy: (row: PersonRow) => void; copied: string; empty: string;
  /** Leaves out class and family news, which belong to the Students and Parents tabs. */
  accountsOnly?: boolean;
  /** The saved password, only while the reader has asked to see passwords. */
  password?: (row: PersonRow) => string | null | undefined;
}) {
  return (
    <section aria-label="People" className="overflow-hidden rounded-2xl border border-border bg-card">
      <label className="flex min-h-12 cursor-pointer items-center gap-3 border-b border-border bg-muted/40 px-3 text-sm font-semibold text-foreground sm:px-4">
        <input type="checkbox" className="h-5 w-5 accent-primary" checked={allPicked} disabled={!total} onChange={onPickAll} />
        Pick all {total}
      </label>
      {rows.length === 0 ? <p className="px-4 py-12 text-center text-sm text-muted-foreground">{empty}</p> : (
        <ul className="divide-y divide-border">
          {rows.map((row) => (
            <li key={`${row.type}-${row.id}`} className="flex items-start gap-3 px-3 py-2.5 hover:bg-muted/40 sm:items-center sm:px-4">
              <input type="checkbox" className="mt-3 h-5 w-5 shrink-0 accent-primary sm:mt-0" checked={picked(row)} onChange={() => onPick(row)} aria-label={`Pick ${row.name}`} />
              <button type="button" onClick={() => onOpen(row)} className="min-h-11 min-w-0 flex-1 text-left">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="break-words font-bold text-foreground">{row.name || 'No name'}</span>
                  <span className={`${PILL} ${TYPE[row.type] ?? 'border-border bg-muted text-foreground'}`}>{row.type}</span>
                  {!accountsOnly && row.type === 'Student' && row.sessionStatus === 'carryover_unconfirmed' && <span className={`${PILL} ${TYPE.School}`}>Not confirmed this term</span>}
                </span>
                <span className="mt-0.5 block break-words text-sm text-muted-foreground">{[row.klass, row.school].filter(Boolean).join(' · ') || row.email || row.phone || 'No school'}</span>
                {row.login && <span className="block break-all text-sm text-muted-foreground">
                  <span className={`font-semibold ${loginTone(row.login)}`}>{LOGIN_WORD[row.login]}</span>{row.email ? ` · ${row.email}` : ''}
                  {row.mail === 'failed' && <span className="font-semibold text-rose-800 dark:text-rose-300"> · Login email failed</span>}
                  {password?.(row) && <span className="font-mono font-bold text-foreground"> · {password(row)}</span>}
                </span>}
                {!accountsOnly && <span className="block break-words text-sm">
                  {row.type === 'Student' ? (row.parentLinked
                    ? <span className="text-emerald-800 dark:text-emerald-300">Parent: {row.parentName || 'linked'}{row.siblingCount ? `, ${row.siblingCount} sibling${row.siblingCount === 1 ? '' : 's'}` : ''}</span>
                    : <span className="text-amber-900 dark:text-amber-300">No parent linked</span>)
                    : row.familyChildren?.length ? <span className="text-foreground">Children: {row.familyChildren.join(', ')}</span> : null}
                </span>}
              </button>
              {row.rcCode && <button type="button" aria-label={`Copy card code of ${row.name}`} onClick={() => onCopy(row)} className="min-h-11 shrink-0 self-center rounded-lg px-2 font-mono text-sm font-bold text-primary hover:bg-primary/10 max-sm:hidden">{copied === `${row.id}:rc` ? 'Copied' : row.rcCode}</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
