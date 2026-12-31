'use client';

import { useRef, useState } from 'react';
import { TrashIcon } from '@/lib/icons';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { FIELD } from '@/components/parents/PhoneContacts';
import { ask, why } from '@/lib/crm/ask';
import type { CrmContact } from '@/lib/crm/contact-list';
import { crmContactTypeFromRole } from '@/lib/crm/stages';
import { day } from '@/components/crm/Block';

export type SavedFile = { id: string; file_name: string; file_size?: number; uploaded_by_name?: string; created_at: string; signed_url?: string };
export type Deal = { id: string; stage: string; estimated_value?: number | null; expected_close_at?: string | null; close_probability?: number | null; notes?: string | null; source?: string | null; owner_name?: string | null };
const fold = 'min-h-12 cursor-pointer py-3.5 font-semibold';
const naira = (n: number) => `₦${n.toLocaleString('en-NG')}`;
const DEAL_STEPS: Record<string, string> = { lead: 'New', qualified: 'Interested', proposal: 'Proposal sent', negotiation: 'Agreeing terms', won: 'Agreed', lost: 'Did not go ahead' };

export function ContactFiles({ contact, files, onChange }: { contact: CrmContact; files: SavedFile[]; onChange: (files: SavedFile[]) => void }) {
  const pick = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  const add = async (file: File) => {
    setBusy(true); setProblem('');
    const form = new FormData();
    form.append('file', file); form.append('contact_id', contact.id); form.append('contact_name', contact.full_name); form.append('contact_type', crmContactTypeFromRole(contact.role));
    try { const { attachment } = await ask('/api/crm/attachments', 'POST', form); onChange([attachment, ...files]); } catch (error) { setProblem(why(error)); } finally { setBusy(false); }
  };
  const remove = async (file: SavedFile) => {
    if (!confirm(`Delete ${file.file_name}?`)) return;
    setProblem('');
    try { await ask(`/api/crm/attachments?id=${file.id}`, 'DELETE'); onChange(files.filter((f) => f.id !== file.id)); } catch (error) { setProblem(why(error)); }
  };
  return (
    <details className="border-t border-border">
      <summary className={fold}>Files{files.length ? ` (${files.length})` : ''}</summary>
      <div className="space-y-2 pb-4">
        {files.map((f) => (
          <div key={f.id} className="flex items-center gap-2 rounded-xl border border-border bg-background pl-3">
            <span className="min-w-0 flex-1 break-words py-2">{f.signed_url ? <a href={f.signed_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline underline-offset-2">{f.file_name}</a> : <b>{f.file_name}</b>}<span className="block text-muted-foreground">{[f.file_size ? `${Math.max(1, Math.round(f.file_size / 1024))} KB` : '', day(f.created_at), f.uploaded_by_name].filter(Boolean).join(', ')}</span></span>
            <button type="button" onClick={() => void remove(f)} aria-label={`Delete ${f.file_name}`} className="grid size-11 shrink-0 place-items-center text-muted-foreground hover:text-rose-700 dark:hover:text-rose-300"><TrashIcon className="size-5" /></button>
          </div>
        ))}
        <button type="button" disabled={busy} onClick={() => pick.current?.click()} className={PLAIN_BUTTON}>{busy ? 'Adding…' : 'Add a file'}</button>
        <p className="text-muted-foreground">Up to 25 MB each.</p>
        <input ref={pick} type="file" aria-label="Choose a file" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void add(file); }} />
        {problem && <p role="alert" className="text-destructive">{problem}</p>}
      </div>
    </details>
  );
}

const EMPTY = { stage: 'lead', value: '', close: '', chance: '', source: '', notes: '' };
/** Money we hope to earn from this person or school. Few contacts have one, so it stays folded. */
export function ContactDeals({ contact, deals, onChange }: { contact: CrmContact; deals: Deal[]; onChange: (deals: Deal[]) => void }) {
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  const run = async (work: () => Promise<void>) => { setBusy(true); setProblem(''); try { await work(); } catch (error) { setProblem(why(error)); } finally { setBusy(false); } };
  const digits = (v: string) => (v.replace(/\D/g, '') ? parseInt(v.replace(/\D/g, ''), 10) : null);
  const add = () => run(async () => {
    const { opportunity } = await ask('/api/crm/opportunities', 'POST', { contact_id: contact.id, contact_name: contact.full_name, stage: form!.stage, estimated_value: digits(form!.value), expected_close_at: form!.close || null, close_probability: digits(form!.chance), notes: form!.notes || null, source: form!.source || null });
    onChange([opportunity, ...deals]); setForm(null);
  });
  const steps = Object.entries(DEAL_STEPS).map(([value, label]) => <option key={value} value={value}>{label}</option>);
  const box = (label: string, key: keyof typeof EMPTY, more: object = {}) => <label className="block font-medium">{label}<input value={form![key]} onChange={(e) => setForm({ ...form!, [key]: e.target.value })} className={FIELD} {...more} /></label>;
  return (
    <details className="border-t border-border">
      <summary className={fold}>Deals{deals.length ? ` (${deals.length})` : ''}</summary>
      <div className="space-y-3 pb-4">
        {deals.map((d) => (
          <div key={d.id} className="space-y-2 rounded-xl border border-border bg-background p-3">
            <div className="flex items-end gap-2">
              <label className="min-w-0 flex-1 font-medium">Where it stands<select disabled={busy} value={d.stage} className={FIELD} onChange={(e) => { const stage = e.target.value; void run(async () => { await ask('/api/crm/opportunities', 'PATCH', { id: d.id, stage }); onChange(deals.map((x) => (x.id === d.id ? { ...x, stage } : x))); }); }}>{steps}</select></label>
              <button type="button" disabled={busy} aria-label="Delete this deal" onClick={() => { if (confirm('Delete this deal?')) void run(async () => { await ask(`/api/crm/opportunities?id=${d.id}`, 'DELETE'); onChange(deals.filter((x) => x.id !== d.id)); }); }} className="grid size-11 shrink-0 place-items-center text-muted-foreground hover:text-rose-700 dark:hover:text-rose-300"><TrashIcon className="size-5" /></button>
            </div>
            <p className="break-words">{[d.estimated_value ? naira(d.estimated_value) : '', d.close_probability != null ? `${d.close_probability}% likely` : '', d.expected_close_at ? `by ${day(d.expected_close_at)}` : '', d.source ? `from ${d.source}` : '', d.owner_name].filter(Boolean).join(', ')}</p>
            {d.notes && <p className="whitespace-pre-wrap break-words text-muted-foreground">{d.notes}</p>}
          </div>
        ))}
        {form ? (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void add(); }}>
            <label className="block font-medium">Where it stands<select value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value })} className={FIELD}>{steps}</select></label>
            {box('How much? (₦)', 'value', { inputMode: 'numeric' })}{box('Hoped for by', 'close', { type: 'date' })}{box('How likely? (0 to 100)', 'chance', { inputMode: 'numeric' })}{box('How they heard of us', 'source')}{box('Note', 'notes')}
            <div className="flex gap-2"><button type="submit" disabled={busy} className={MAIN_BUTTON}>Save</button><button type="button" onClick={() => setForm(null)} className={PLAIN_BUTTON}>Cancel</button></div>
          </form>
        ) : <button type="button" onClick={() => setForm(EMPTY)} className={PLAIN_BUTTON}>Add a deal</button>}
        {problem && <p role="alert" className="text-destructive">{problem}</p>}
      </div>
    </details>
  );
}
