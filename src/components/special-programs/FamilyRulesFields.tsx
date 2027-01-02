'use client';

import { Plus, Trash2 } from 'lucide-react';

export type FamilyRule = { title: string; text: string };

/** What the page promises a family, such as a missed lesson or money back. In the office's own words. */
export function FamilyRulesFields({ value, onChange, labelCls, fieldCls }: { value: FamilyRule[]; onChange: (value: FamilyRule[]) => void; labelCls: string; fieldCls: string }) {
  const put = (i: number, part: Partial<FamilyRule>) => onChange(value.map((r, n) => (n === i ? { ...r, ...part } : r)));
  return (
    <details className="rounded-xl border border-border px-4" open={value.length > 0}>
      <summary className="flex min-h-12 cursor-pointer items-center text-sm font-semibold text-foreground">Rules for families: missed lessons and refunds</summary>
      <div className="space-y-3 pb-4">
        {value.map((r, i) => (
          <div key={i} className="space-y-2 rounded-lg bg-muted/40 p-3">
            <div className="flex items-end gap-2">
              <label className={`${labelCls} flex-1`}>Title<input value={r.title} onChange={(e) => put(i, { title: e.target.value })} className={fieldCls} /></label>
              <button type="button" aria-label={`Remove ${r.title || 'this rule'}`} onClick={() => onChange(value.filter((_, n) => n !== i))} className="grid size-11 place-items-center rounded-lg text-muted-foreground hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
            </div>
            <label className={labelCls}>What we do<textarea rows={2} value={r.text} onChange={(e) => put(i, { text: e.target.value })} className={fieldCls} /></label>
          </div>
        ))}
        <button type="button" onClick={() => onChange([...value, { title: '', text: '' }])} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary"><Plus className="h-4 w-4" /> Add a rule</button>
      </div>
    </details>
  );
}
