'use client';

import { useState } from 'react';
import { PlusIcon, TrashIcon } from '@/lib/icons';
import { addUpSplits, type SplitLine } from '@/lib/billing/one-payment';
import { INLINE, QUIET } from './term-papers-ui';

export interface SplitOffice { id: string; role: string; pct: string; accountNumber: string }
export interface NewSplit { pct: number; keep: number; offices: SplitOffice[] }

const FIELD = 'min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base font-semibold text-foreground sm:text-sm';
const num = (s: string) => Math.max(0, Number.parseFloat(s) || 0);

/**
 * How the money is shared, for every term and section picked, on one card.
 * A change made here is saved for all of them, so nobody has to open each term.
 */
export function SplitCard({ title, lines, received, money, split, withOffices, alsoPrice, startOpen = false, onSave, onPrint, onList }: {
  title: string; lines: readonly SplitLine[]; received: number | null; money: (n: number) => string;
  /** What is used now. It fills the boxes when the split is changed. */
  split: NewSplit; withOffices: boolean;
  /** The change also becomes the school's price on the Fees page. */
  alsoPrice: boolean;
  /** Opens with the boxes ready, for a link that promised a change. */
  startOpen?: boolean;
  onSave: (split: NewSplit) => void; onPrint?: () => void; onList?: (year: SplitLine['year'], term: SplitLine['term']) => void;
}) {
  const boxes = () => ({ pct: String(split.pct), keep: String(split.keep), offices: split.offices.map((o) => ({ ...o })) });
  const [draft, setDraft] = useState<{ pct: string; keep: string; offices: SplitOffice[] } | null>(() => (startOpen ? boxes() : null));
  const { terms, offices, total, school, lines: rows } = addUpSplits(lines);
  if (!rows.length) return null;
  const several = terms.length > 1, got = Math.min(received ?? 0, total.rillcod), left = total.rillcod - got;
  const pcts = new Set(rows.map((l) => l.pct));
  const where = several ? `all ${terms.length} terms` : 'this term';
  const given = draft ? Math.round(draft.offices.reduce((n, o) => n + num(o.pct), 0) * 100) / 100 : 100;
  const wrong = !draft ? '' : num(draft.pct) > 100 ? 'Rillcod’s part cannot be more than 100%.' : withOffices && draft.offices.length > 0 && Math.abs(given - 100) >= 0.01 ? `The offices add up to ${given}%. They must add up to 100%.` : '';
  const office = (id: string, change: Partial<SplitOffice>) => setDraft((d) => d && { ...d, offices: d.offices.map((o) => (o.id === id ? { ...o, ...change } : o)) });

  return (
    <section aria-label="How the money is shared" className="overflow-hidden rounded-2xl border border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-50">
      <div className="p-4 sm:p-5">
        <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">{title}</p>
        <p className="mt-1 text-3xl font-bold tabular-nums">{money(total.amountPaid)}</p>
        <p className="text-sm text-emerald-900 dark:text-emerald-200">{total.count} payment{total.count === 1 ? '' : 's'}</p>
        <div aria-hidden className="mt-3 flex h-3 gap-0.5 overflow-hidden rounded-full"><span style={{ flexGrow: total.rillcod }} className="bg-[#3987E5]" /><span style={{ flexGrow: school }} className="bg-slate-400 dark:bg-slate-500" /></div>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
          <div><dt className="flex items-center gap-2 text-sm"><span aria-hidden className="h-2.5 w-2.5 rounded-full bg-[#3987E5]" />Rillcod{pcts.size === 1 ? `, ${[...pcts][0]}%` : ''}</dt><dd className="text-xl font-bold tabular-nums">{money(total.rillcod)}</dd></div>
          <div><dt className="flex items-center gap-2 text-sm"><span aria-hidden className="h-2.5 w-2.5 rounded-full bg-slate-400 dark:bg-slate-500" />School in all</dt><dd className="text-xl font-bold tabular-nums">{money(school)}</dd></div>
          {total.facilities > 0 && <div><dt className="text-sm">For school facilities</dt><dd className="text-base font-bold tabular-nums">{money(total.facilities)}</dd></div>}
          {total.facilities > 0 && <div><dt className="text-sm">For school offices</dt><dd className="text-base font-bold tabular-nums">{money(total.offices)}</dd></div>}
        </dl>
        <p className="mt-4 border-t border-emerald-300 pt-3 dark:border-emerald-500/30">
          {got > 0 && left <= 0 ? <strong>Rillcod’s part is fully paid.</strong> : <>{several ? 'Pay Rillcod once' : 'Pay Rillcod'}: <strong className="tabular-nums">{money(left)}</strong>{got > 0 ? `. ${money(got)} has come already.` : ''}</>}
        </p>
        {!draft && (
          <div className="mt-3 grid gap-2 sm:flex">
            <button type="button" className="min-h-12 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground hover:bg-primary/90" onClick={() => setDraft(boxes())}>Change the split</button>
            {onPrint && <button type="button" onClick={onPrint} className={`${QUIET} min-h-12`}>{several ? 'Print the one-payment record' : 'Print the settlement summary'}</button>}
          </div>
        )}
      </div>

      {draft && (
        <form aria-label="Change the split" className="space-y-4 border-t border-emerald-300 bg-card p-4 text-foreground dark:border-emerald-500/30 sm:p-5" onSubmit={(e) => { e.preventDefault(); if (wrong) return; onSave({ pct: num(draft.pct), keep: num(draft.keep), offices: draft.offices.filter((o) => o.role.trim()) }); setDraft(null); }}>
          <p className="text-lg font-bold">Change the split for {where}</p>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col justify-end gap-1 text-sm">Kept by the school first, for each learner<input type="number" inputMode="numeric" min={0} value={draft.keep} onChange={(e) => setDraft({ ...draft, keep: e.target.value })} className={FIELD} /></label>
            <label className="flex flex-col justify-end gap-1 text-sm">Rillcod’s part of the rest, %<input type="number" inputMode="decimal" min={0} max={100} step="any" value={draft.pct} onChange={(e) => setDraft({ ...draft, pct: e.target.value })} className={FIELD} /></label>
          </div>
          {withOffices && (
            <fieldset>
              <legend className="font-bold">Offices of the school</legend>
              <p className="text-sm text-muted-foreground">They share the school’s {Math.round((100 - num(draft.pct)) * 100) / 100}%. The small box is each office’s part, in %.</p>
              <ul className="divide-y divide-border">
                {draft.offices.map((o, i) => (
                  <li key={o.id} className="grid grid-cols-[minmax(0,1fr)_5rem_2.75rem] items-center gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_5rem_minmax(0,12rem)_2.75rem]">
                    <input aria-label={`Office ${i + 1}`} placeholder="Name of the office" value={o.role} onChange={(e) => office(o.id, { role: e.target.value })} className={FIELD} />
                    <input aria-label={`Part of ${o.role || `office ${i + 1}`}, %`} type="number" inputMode="decimal" min={0} max={100} step="any" value={o.pct} onChange={(e) => office(o.id, { pct: e.target.value })} className={FIELD} />
                    <button type="button" aria-label={`Remove ${o.role || `office ${i + 1}`}`} onClick={() => setDraft({ ...draft, offices: draft.offices.filter((x) => x.id !== o.id) })} className="grid h-11 w-11 place-items-center rounded-xl text-rose-700 hover:bg-muted dark:text-rose-300 sm:order-last"><TrashIcon className="h-5 w-5" /></button>
                    <input aria-label={`Account number of ${o.role || `office ${i + 1}`}`} inputMode="numeric" placeholder="Account number" value={o.accountNumber} onChange={(e) => office(o.id, { accountNumber: e.target.value })} className={`${FIELD} col-span-3 sm:col-span-1`} />
                  </li>
                ))}
              </ul>
              <button type="button" onClick={() => setDraft({ ...draft, offices: [...draft.offices, { id: `row-${Date.now()}`, role: '', pct: String(Math.max(0, Math.round((100 - given) * 100) / 100)), accountNumber: '' }] })} className={`${QUIET} inline-flex items-center gap-1.5`}><PlusIcon className="h-4 w-4" /> Add an office</button>
            </fieldset>
          )}
          {wrong && <p role="alert" className="font-semibold text-rose-700 dark:text-rose-300">{wrong}</p>}
          <p className="text-sm text-muted-foreground">This changes {where}, for every section shown.{alsoPrice ? ' It also becomes the school’s price on the Fees page.' : ''}</p>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <button type="submit" disabled={!!wrong} className="min-h-12 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">Save for {where}</button>
            <button type="button" onClick={() => setDraft(null)} className={`${QUIET} min-h-12`}>Cancel</button>
          </div>
        </form>
      )}

      {!draft && (rows.length > 1 || (withOffices && offices.length > 0)) && (
        <div className="grid grid-cols-1 gap-x-8 border-t border-emerald-300 bg-card px-4 text-foreground dark:border-emerald-500/30 sm:px-5 lg:grid-cols-2">
          {rows.length > 1 && (
            <div className="py-4">
              <h4 className="font-bold">Each term</h4>
              <ul className="divide-y divide-border">
                {terms.map((t) => {
                  const own = rows.filter((l) => `${l.year}-${l.term}` === t.key), sum = (of: (l: SplitLine) => number) => own.reduce((n, l) => n + of(l), 0);
                  return (
                    <li key={t.key} className="py-3">
                      <p className="flex justify-between gap-3 font-semibold"><span>{t.name}</span><span className="tabular-nums">{money(sum((l) => l.amountPaid))}</span></p>
                      <p className="flex justify-between gap-3 text-sm text-muted-foreground"><span>Rillcod <b className="tabular-nums text-foreground">{money(sum((l) => l.rillcod))}</b></span><span>School <b className="tabular-nums text-foreground">{money(sum((l) => l.offices + l.facilities))}</b></span></p>
                      {own.length > 1 && own.map((l) => <p key={l.section} className="flex justify-between gap-3 text-sm text-muted-foreground"><span>{l.section}, {l.count}</span><span className="tabular-nums">Rillcod {money(l.rillcod)}</span></p>)}
                      {onList && <button type="button" className={INLINE} aria-label={`Change the learners and amounts, ${t.name}`} onClick={() => onList(own[0].year, own[0].term)}>Change the learners and amounts</button>}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {withOffices && offices.length > 0 && (
            <div className={`py-4 ${rows.length > 1 ? 'border-t border-border lg:border-t-0' : ''}`}>
              <h4 className="font-bold">Each office{several ? ', for all the terms' : ''}</h4>
              <ul className="divide-y divide-border">
                {offices.map((o) => <li key={o.role} className="flex items-center justify-between gap-3 py-2.5"><span className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{o.role}{o.account && <span className="block font-normal tabular-nums text-muted-foreground">{o.account}</span>}</span><span className="shrink-0 font-bold tabular-nums">{money(o.total)}</span></li>)}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
