'use client';

import { useEffect, useMemo, useState } from 'react';
import { DocumentTextIcon, PlusIcon, SparklesIcon } from '@/lib/icons';
import type { DocCoverage } from '@/lib/billing/doc-coverage';
import { rillcodPartOf } from '@/lib/billing/document-set';
import type { StatementTerm } from '@/lib/billing/statement-html';
import { LIST_CHANGED, LIST_TERMS, narrowLists, savedLists, sessionName, TERM_NAMES, type SavedList } from '@/lib/finance/learner-list';
import { INLINE, QUIET, SECTION_NAMES } from './term-papers-ui';

export interface FrontPaper {
  ref: string;
  type: string;
  amount?: number;
  studentCount?: number;
  date: string;
  updatedAt?: string;
  archived?: boolean;
  coverage?: DocCoverage | null;
}

interface Props<T extends FrontPaper> {
  schoolId: string;
  schoolName: string;
  currency: string;
  /** Sessions a new term can be added to, e.g. '2026'. */
  years: string[];
  papers: T[];
  /** Bumped when the database copy replaced what is on this device. */
  version: number;
  onSeePapers: (lists: SavedList[], changeSplit?: boolean) => void;
  onChangeList: (year: string, term: StatementTerm) => void;
  onImport: () => void;
  onOpenPaper: (paper: T) => void;
  onPutAway?: (paper: T) => void;
}

const periodOf = (l: Pick<SavedList, 'year' | 'term'>) => `${l.year}-T${l.term}`;
const day = (iso?: string) => {
  const d = new Date(iso ?? '');
  return Number.isNaN(d.getTime()) ? '' : `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
};
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

function paperName(p: FrontPaper): string {
  if (p.type === 'settlement_pack') return 'Settlement';
  return p.coverage?.role === 'schedule' ? 'Learner list' : 'Account statement';
}

/**
 * One school's payment document on one page: the total, then each term, then the papers of that term.
 * It holds nothing itself. The learner lists are the record; the total is added up from them.
 */
export function PaymentDocumentFront<T extends FrontPaper>({
  schoolId, schoolName, currency, years, papers, version, onSeePapers, onChangeList, onImport, onOpenPaper, onPutAway,
}: Props<T>) {
  const [changes, setChanges] = useState(0);
  const [year, setYear] = useState('');
  const [term, setTerm] = useState<StatementTerm | ''>('');
  useEffect(() => {
    const again = () => setChanges((n) => n + 1);
    window.addEventListener(LIST_CHANGED, again);
    return () => window.removeEventListener(LIST_CHANGED, again);
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- version and changes say when the saved lists moved
  const lists = useMemo(() => savedLists(schoolId), [schoolId, version, changes]);

  const money = (n: number) => `${currency === 'USD' ? '$' : '₦'}${n.toLocaleString('en-NG')}`;
  const total = lists.reduce((n, l) => n + l.totalAmount, 0);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the splits are saved beside the lists
  const part = useMemo(() => (lists.length ? rillcodPartOf(schoolId, lists) : null), [lists]);
  const payments = lists.reduce((n, l) => n + l.rows.length, 0);
  const current = papers.filter((p) => !p.archived && p.coverage);
  const ofTerm = (l: SavedList) => current.filter((p) => p.coverage!.periods.length === 1 && p.coverage!.periods[0] === periodOf(l));
  const whole = current.filter((p) => p.coverage!.periods.length !== 1);

  const paperLine = (p: T) => {
    const section = p.coverage && p.coverage.section !== 'all' ? SECTION_NAMES[p.coverage.section] : 'All sections';
    return (
      <li key={p.ref} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
        <span className="min-w-0 flex-1 basis-52">
          <span className="block text-sm font-semibold text-foreground">{paperName(p)}, {section}</span>
          <span className="block text-xs text-muted-foreground">
            {[p.studentCount ? many(p.studentCount, 'learner') : '', p.amount ? `${p.type === 'settlement_pack' ? 'Rillcod’s part ' : ''}${money(p.amount)}` : '', day(p.updatedAt || p.date) && `saved ${day(p.updatedAt || p.date)}`, p.ref].filter(Boolean).join(' · ')}
          </span>
        </span>
        <button type="button" onClick={() => onOpenPaper(p)} aria-label={`Open ${p.ref}`} className="min-h-11 px-2 text-sm font-bold text-primary">Open</button>
        {onPutAway && <button type="button" onClick={() => onPutAway(p)} aria-label={`Put away ${p.ref}`} className="min-h-11 px-2 text-sm font-semibold text-muted-foreground hover:text-foreground">Put away</button>}
      </li>
    );
  };

  return (
    <div className="space-y-4">
      <section aria-label="The whole document" className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 dark:border-emerald-500/30 dark:bg-emerald-500/10 sm:p-5">
        <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">Payment document{schoolName ? ` for ${schoolName}` : ''}</p>
        {lists.length > 0 ? (
          <>
            <p className="mt-1 text-3xl font-bold tabular-nums text-emerald-950 dark:text-emerald-50">{money(total)}</p>
            <p className="mt-1 text-sm text-emerald-900 dark:text-emerald-200">
              {many(payments, 'payment')} from {many(lists.length, 'term')}, added up from the {lists.length === 1 ? 'list' : 'lists'} below.
            </p>
            {part != null && part <= total && (
              <>
                <div aria-hidden className="mt-3 flex h-3 gap-0.5 overflow-hidden rounded-full"><span style={{ flexGrow: part }} className="bg-[#3987E5]" /><span style={{ flexGrow: total - part }} className="bg-slate-400 dark:bg-slate-500" /></div>
                <dl className="mt-2 flex flex-wrap gap-x-8 gap-y-2 text-emerald-950 dark:text-emerald-50">
                  <div><dt className="flex items-center gap-2 text-sm"><span aria-hidden className="h-2.5 w-2.5 rounded-full bg-[#3987E5]" />Rillcod</dt><dd className="text-xl font-bold tabular-nums">{money(part)}</dd></div>
                  <div><dt className="flex items-center gap-2 text-sm"><span aria-hidden className="h-2.5 w-2.5 rounded-full bg-slate-400 dark:bg-slate-500" />School</dt><dd className="text-xl font-bold tabular-nums">{money(total - part)}</dd></div>
                </dl>
                <button type="button" onClick={() => onSeePapers(lists, true)} className={INLINE}>Change the split</button>
              </>
            )}
            <button type="button" onClick={() => onSeePapers(lists)} className="mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-bold text-primary-foreground hover:bg-primary/90 sm:w-auto">
              <DocumentTextIcon className="h-5 w-5" /> {lists.length === 1 ? 'Open the settlement' : `Open the settlement for all ${lists.length} terms`}
            </button>
          </>
        ) : (
          <>
            <p className="mt-1 text-sm text-emerald-900 dark:text-emerald-200">Nothing here yet. Start with a list of who paid; every paper is then made from it.</p>
            <button type="button" onClick={onImport} className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-bold text-primary-foreground hover:bg-primary/90 sm:w-auto">
              <SparklesIcon className="h-5 w-5" /> Import a list
            </button>
          </>
        )}
        {whole.length > 0 && (
          <details className="mt-3 rounded-xl border border-border bg-card px-3">
            <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold text-foreground">Saved {whole.length === 1 ? 'copy' : 'copies'} of several terms together ({whole.length})</summary>
            <ul className="divide-y divide-border pb-2">{whole.map(paperLine)}</ul>
          </details>
        )}
      </section>

      {lists.map((l) => {
        const own = ofTerm(l);
        const parts = (['primary', 'junior_secondary', 'senior_secondary'] as const)
          .map((s) => [SECTION_NAMES[s], narrowLists([l], s)[0]?.rows.length ?? 0] as const).filter(([, n]) => n > 0);
        return (
          <section key={l.key} aria-label={l.label} className="rounded-2xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
              <div>
                <h3 className="text-base font-bold text-foreground">{TERM_NAMES[l.term]} {sessionName(l.year)}</h3>
                <p className="text-sm text-muted-foreground">{many(l.rows.length, 'payment')}{parts.length ? `: ${parts.map(([name, n]) => `${name} ${n}`).join(', ')}` : ''}</p>
              </div>
              <p className="text-xl font-bold tabular-nums text-foreground">{money(l.totalAmount)}</p>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:flex">
              <button type="button" onClick={() => onChangeList(l.year, l.term)} aria-label={`Change the list, ${l.label}`} className={QUIET}>Change the list</button>
              <button type="button" onClick={() => onSeePapers([l])} aria-label={`See this term, ${l.label}`} className={QUIET}>Only this term</button>
            </div>
            {own.length > 0 && (
              <details className="mt-2 border-t border-border">
                <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold text-foreground">Saved papers of this term ({own.length})</summary>
                <ul className="divide-y divide-border">{own.map(paperLine)}</ul>
              </details>
            )}
          </section>
        );
      })}

      <section aria-label="Add a term" className="flex flex-col gap-2 rounded-2xl border border-dashed border-border p-4 sm:flex-row sm:items-center">
        <p className="flex-1 text-sm font-bold text-foreground">{lists.length ? 'Add another term' : 'Or type the list yourself'}</p>
        <select aria-label="Session of the new term" value={year} onChange={(e) => setYear(e.target.value)} className={QUIET}>
          <option value="">Session</option>
          {years.map((y) => <option key={y} value={y}>{sessionName(y)}</option>)}
        </select>
        <select aria-label="The new term" value={term} onChange={(e) => setTerm(e.target.value as StatementTerm | '')} className={QUIET}>
          <option value="">Term</option>
          {LIST_TERMS.map((t) => <option key={t} value={t}>{TERM_NAMES[t]}</option>)}
        </select>
        {year && term && (
          <button type="button" onClick={() => onChangeList(year, term)} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground hover:bg-primary/90">
            <PlusIcon className="h-4 w-4" /> Open its list
          </button>
        )}
      </section>
    </div>
  );
}
