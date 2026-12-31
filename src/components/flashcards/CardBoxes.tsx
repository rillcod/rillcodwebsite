'use client';

import { useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { Field, boxLook } from '@/components/forms/FormKit';
import { CARD_LOOKS } from './templates';

export type CardWords = { front: string; back: string; front_image_url?: string | null; back_image_url?: string | null; template?: string | null; difficulty_level?: string | null; tags?: string[] | null; notes?: string | null };

function Picture({ label, value, onChange }: { label: string; value?: string | null; onChange: (url: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const pick = async (file?: File) => {
    if (!file) return;
    setBusy(true); setProblem('');
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/files/upload', { method: 'POST', body: form });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data?.public_url) throw new Error();
      onChange(json.data.public_url);
    } catch { setProblem('The picture did not go up. Try again.'); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">{label}</p>
      {value ? (
        <div className="flex items-center gap-3"><img src={value} alt="" className="h-20 rounded-lg border border-border object-contain" /><button type="button" onClick={() => onChange(null)} className="min-h-11 text-sm font-semibold text-primary underline underline-offset-2">Remove</button></div>
      ) : (
        <label className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 text-sm font-semibold focus-within:ring-2 focus-within:ring-primary/40">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} {busy ? 'Adding…' : 'Add a picture'}
          <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; void pick(file); }} />
        </label>
      )}
      {problem && <p role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-300">{problem}</p>}
    </div>
  );
}

/** The boxes of one card. The question and the answer are enough; the rest is folded away. */
export function CardBoxes({ card, onChange }: { card: CardWords; onChange: (patch: Partial<CardWords>) => void }) {
  const [tags, setTags] = useState((card.tags ?? []).join(', '));
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Question"><textarea rows={3} value={card.front} onChange={(e) => onChange({ front: e.target.value })} className={boxLook()} /></Field>
        <Field label="Answer"><textarea rows={3} value={card.back} onChange={(e) => onChange({ back: e.target.value })} className={boxLook()} /></Field>
      </div>
      <details className="rounded-xl border border-border px-4">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Pictures and more</summary>
        <div className="grid gap-4 pb-4 pt-2 sm:grid-cols-2">
          <Picture label="Picture with the question" value={card.front_image_url} onChange={(url) => onChange({ front_image_url: url })} />
          <Picture label="Picture with the answer" value={card.back_image_url} onChange={(url) => onChange({ back_image_url: url })} />
          <Field label="Look"><select value={card.template || 'classic'} onChange={(e) => onChange({ template: e.target.value })} className={boxLook()}>{CARD_LOOKS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          <Field label="How hard"><select value={card.difficulty_level || 'medium'} onChange={(e) => onChange({ difficulty_level: e.target.value })} className={boxLook()}><option value="easy">Easy</option><option value="medium">Middle</option><option value="hard">Hard</option></select></Field>
          <Field label="Topics" hint="Put a comma between them."><input value={tags} onChange={(e) => { setTags(e.target.value); onChange({ tags: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) }); }} className={boxLook()} /></Field>
          <Field label="Note for the teacher"><input value={card.notes ?? ''} onChange={(e) => onChange({ notes: e.target.value })} className={boxLook()} /></Field>
        </div>
      </details>
    </div>
  );
}
