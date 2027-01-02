'use client';

import { useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';

/** The office puts the words of a parent or a learner on the website, or takes them off. The writer can take their own off too. */
export function ShowOnWebsite({ id, learner = false, original, agreed, shown, office, onDone }: { id: string; learner?: boolean; original: string; agreed: boolean; shown: string | null; office: boolean; onDone: (words: string | null) => void }) {
  const [words, setWords] = useState(shown ?? original);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const go = async (method: 'POST' | 'DELETE') => {
    setBusy(true); setProblem('');
    try {
      const res = await fetch(`/api/feedback/${id}/show`, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'POST' ? JSON.stringify({ words }) : undefined });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'It was not saved. Please try again.');
      onDone(method === 'POST' ? json.shown : null);
    } catch (cause) { setProblem(cause instanceof Error ? cause.message : 'It was not saved. Please try again.'); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card p-4 text-foreground">
      <p className="font-semibold">{shown ? 'This is on our website' : 'Show it on our website?'}</p>
      {!agreed && !shown ? <p className="text-muted-foreground">They did not say we may show it, so it stays here.</p> : office ? (
        <>
          <textarea aria-label="Words on the website" rows={4} value={words} onChange={(e) => setWords(e.target.value)} className="w-full rounded-xl border border-border bg-background px-3 py-2 text-base outline-none focus:border-primary" />
          <p className="text-muted-foreground">{learner ? 'People see these words and only the class level, such as JSS 2. The child is never named. Cut out any name, school or phone number and put … in its place.' : 'Families see these words and the parent’s first name. Cut out a child’s name and put … in its place.'} You cannot change their words.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || !words.trim() || words === shown} className={MAIN_BUTTON} onClick={() => void go('POST')}>{busy ? 'Saving…' : shown ? 'Save the change' : 'Put it on the website'}</button>
            {shown && <button type="button" disabled={busy} className={PLAIN_BUTTON} onClick={() => void go('DELETE')}>Take it off</button>}
          </div>
        </>
      ) : <button type="button" disabled={busy} className={PLAIN_BUTTON} onClick={() => void go('DELETE')}>{busy ? 'Taking it off…' : 'Take my words off the website'}</button>}
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
    </div>
  );
}
