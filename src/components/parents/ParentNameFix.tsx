'use client';

import { useState } from 'react';
import { MAIN_BUTTON } from '@/components/people/PeopleList';
import { fetchActionJson } from '@/lib/async-timeout';

/** Some parents wrote the child's name where their own belongs. Shown only for them, and gone once it is right. */
export function ParentNameFix({ parentId, onSaved }: { parentId: string; onSaved: (name: string) => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setBusy(true); setError('');
    try {
      const { response, data } = await fetchActionJson<{ error?: string }>('/api/parents/manage', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ parent_id: parentId, full_name: name.trim() }),
      });
      if (!response.ok) throw new Error(data.error || 'It did not save. Try again.');
      onSaved(name.trim());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'It did not save. Try again.');
    } finally { setBusy(false); }
  }
  return (
    <form className="mt-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3" onSubmit={(e) => { e.preventDefault(); if (name.trim().length > 1 && !busy) void save(); }}>
      <p className="text-sm font-semibold text-amber-900 dark:text-amber-300">This is the child’s name. What is the parent’s name?</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <input aria-label="Parent’s name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Such as Mrs Joy Eric" className="min-h-11 min-w-0 flex-1 basis-48 rounded-xl border border-border bg-background px-3 text-base text-foreground" />
        <button type="submit" disabled={busy || name.trim().length < 2} className={MAIN_BUTTON}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    </form>
  );
}
