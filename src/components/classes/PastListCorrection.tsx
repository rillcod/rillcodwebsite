'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

type Person = { id: string; full_name: string; grade: string | null; class_then: string | null };

/** Adds a learner to a finished term's class list. Taking one off is on their row. */
export function PastListCorrection({ classId, termId, termName, onList, onChanged }: {
  classId: string;
  termId: string;
  termName: string;
  /** Ids already on the list shown. */
  onList: ReadonlySet<string>;
  onChanged: () => void;
}) {
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<Person[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const request = useRef(0);

  useEffect(() => {
    const mine = ++request.current;
    const text = query.trim();
    if (text.length < 2) { setPeople([]); setNote(''); return; }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/classes/${classId}/term-history?term_id=${termId}&find=${encodeURIComponent(text)}`, { cache: 'no-store' });
        const json = await res.json().catch(() => ({}));
        if (mine !== request.current) return;
        if (!res.ok) { setPeople([]); setNote(json.error || 'The search did not work. Please try again.'); return; }
        setPeople(json.people ?? []);
        setNote((json.people ?? []).length ? '' : 'No student of this school has that name.');
      } catch {
        if (mine === request.current) { setPeople([]); setNote('No connection. Please try again.'); }
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [query, classId, termId]);

  const add = async (person: Person) => {
    const move = !!person.class_then;
    if (move && !window.confirm(`${person.full_name} is on the ${termName} list of ${person.class_then}. Move them to this class for that term?`)) return;
    setBusy(person.id);
    const message = await correctPastList(classId, { term_id: termId, action: 'add', student_ids: [person.id], move });
    setBusy(null);
    if (message) { toast.error(message); return; }
    toast.success(`${person.full_name} is now on the ${termName} list`);
    setPeople((list) => list.filter((p) => p.id !== person.id));
    onChanged();
  };

  return (
    <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
      <label className="block text-sm font-bold text-foreground">
        Add someone who was in this class in {termName}
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type a student's name"
          className="mt-1.5 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base font-normal text-foreground sm:text-sm" />
      </label>
      {note && <p role="status" className="text-sm text-muted-foreground">{note}</p>}
      {people.filter((p) => !onList.has(p.id)).map((p) => (
        <div key={p.id} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-foreground">{p.full_name}</p>
            <p className="text-xs text-muted-foreground">{p.class_then ? `In ${p.class_then} that term` : 'On no class list that term'}</p>
          </div>
          <button type="button" disabled={busy !== null} onClick={() => void add(p)}
            className="min-h-11 shrink-0 rounded-xl border border-border bg-background px-4 text-sm font-bold text-foreground hover:border-primary/50 disabled:opacity-50">
            {busy === p.id ? 'Saving…' : p.class_then ? 'Move here' : 'Add'}
          </button>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">This changes only the {termName} list. Reports, scores and today&apos;s class stay the same.</p>
    </div>
  );
}

/** Returns a message when it did not work. */
export async function correctPastList(classId: string, body: {
  term_id: string; action: 'add' | 'remove'; student_ids: string[]; move?: boolean;
}): Promise<string | null> {
  try {
    const res = await fetch(`/api/classes/${classId}/term-history`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    return res.ok ? null : json.error || 'The list could not be changed. Please try again.';
  } catch {
    return 'No connection. Nothing was changed.';
  }
}
