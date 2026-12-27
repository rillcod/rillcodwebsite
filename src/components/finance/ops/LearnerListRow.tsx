'use client';

import { memo, useState } from 'react';
import { TrashIcon } from '@/lib/icons';
import { normalizeCollectionClass } from '@/lib/billing/class-grouping';
import type { ManualSheetEntry } from '@/lib/billing/statement-html';

export const CLASS_GROUPS = [
  { label: 'Nursery', classes: ['Creche', 'Nursery 1', 'Nursery 2', 'Nursery 3', 'Reception'] },
  { label: 'Primary', classes: ['Basic 1', 'Basic 2', 'Basic 3', 'Basic 4', 'Basic 5', 'Basic 6'] },
  { label: 'Junior Secondary', classes: ['JSS 1', 'JSS 2', 'JSS 3'] },
  { label: 'Senior Secondary', classes: ['SS 1', 'SS 2', 'SS 3'] },
];
const USUAL = new Set(CLASS_GROUPS.flatMap((g) => g.classes));

/** Classes in use at this school that are not in the usual list, such as "Basic 4A". */
export function otherClasses(labels: Array<string | null | undefined>): string[] {
  return [...new Set(labels.map((l) => normalizeCollectionClass(l)).filter((l) => l && !USUAL.has(l)))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

export const FIELD = 'w-full min-h-11 rounded-xl border border-border bg-background px-3 py-2 text-base text-foreground focus:border-primary focus:outline-none sm:text-sm';

export function ClassSelect({ value, others, label, onChange, extra }: { value: string; others: string[]; label: string; onChange: (cls: string) => void; extra?: React.ReactNode }) {
  const shown = normalizeCollectionClass(value);
  return (
    <select aria-label={label} value={shown} onChange={(e) => onChange(e.target.value)} className={FIELD}>
      <option value="">Class</option>
      {shown && !USUAL.has(shown) && !others.includes(shown) && <option value={shown}>{shown}</option>}
      {CLASS_GROUPS.map((g) => (
        <optgroup key={g.label} label={g.label}>
          {g.classes.map((c) => <option key={c} value={c}>{c}</option>)}
        </optgroup>
      ))}
      {others.length > 0 && (
        <optgroup label="Other classes here">
          {others.map((c) => <option key={c} value={c}>{c}</option>)}
        </optgroup>
      )}
      {extra}
    </select>
  );
}

/** Saves when the person leaves the box, so a sorted list does not move under their hands. */
function TypeBox({ value, onSave, ...rest }: { value: string; onSave: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onBlur'>) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      {...rest}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value) onSave(draft);
        setDraft(null);
      }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    />
  );
}

interface Props {
  row: ManualSheetEntry;
  number: number;
  others: string[];
  /** The same receipt number is on another learner */
  shared: boolean;
  onChange: (uid: string, patch: Partial<ManualSheetEntry>) => void;
  onRemove: (row: ManualSheetEntry) => void;
  onCopy: (row: ManualSheetEntry) => void;
}

/** One learner: a card on a phone, a line on a computer. */
export const LearnerListRow = memo(function LearnerListRow({ row, number, others, shared, onChange, onRemove, onCopy }: Props) {
  const who = row.full_name || `row ${number}`;
  return (
    <div className="grid grid-cols-2 gap-2 p-3 lg:grid-cols-[2rem_minmax(0,3fr)_minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(0,1.3fr)_minmax(0,1.4fr)_auto] lg:items-center">
      <span className="hidden text-sm tabular-nums text-muted-foreground lg:block">{number}</span>
      <div className="col-span-2 flex items-center gap-2 lg:col-span-1">
        <TypeBox type="text" aria-label={`Name on row ${number}`} value={row.full_name} onSave={(v) => onChange(row.uid, { full_name: v.trim() })} placeholder="Learner's name" className={`${FIELD} font-semibold`} />
        <button type="button" onClick={() => onRemove(row)} aria-label={`Remove ${who}`} className="flex min-h-11 min-w-11 items-center justify-center rounded-xl text-rose-700 hover:bg-rose-500/10 dark:text-rose-300 lg:hidden">
          <TrashIcon className="h-5 w-5" />
        </button>
      </div>
      <ClassSelect value={row.class_label} others={others} label={`Class for ${who}`} onChange={(cls) => onChange(row.uid, { class_label: cls || '—' })} />
      <TypeBox type="number" inputMode="numeric" min={0} aria-label={`Amount for ${who}`} value={row.amount ? String(row.amount) : ''} onSave={(v) => onChange(row.uid, { amount: Math.max(0, parseFloat(v) || 0) })} placeholder="Amount" className={`${FIELD} tabular-nums`} />
      <div>
        <TypeBox type="text" aria-label={`Receipt number for ${who}`} value={row.receipt_no} onSave={(v) => onChange(row.uid, { receipt_no: v.trim() })} placeholder="Receipt no." className={`${FIELD} ${shared ? 'border-amber-500' : ''}`} />
        {shared && <p className="pt-1 text-xs text-amber-800 dark:text-amber-300">Also on another learner</p>}
      </div>
      <input type="date" aria-label={`Date paid for ${who}`} value={row.payment_date || ''} onChange={(e) => onChange(row.uid, { payment_date: e.target.value })} className={FIELD} />
      <div className="hidden items-center lg:flex">
        <button type="button" onClick={() => onCopy(row)} aria-label={`Copy ${who} to a new row`} title="Copy to a new row" className="min-h-11 min-w-9 rounded-xl text-lg text-muted-foreground hover:bg-muted">+</button>
        <button type="button" onClick={() => onRemove(row)} aria-label={`Remove ${who}`} className="flex min-h-11 min-w-9 items-center justify-center rounded-xl text-rose-700 hover:bg-rose-500/10 dark:text-rose-300">
          <TrashIcon className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
});
