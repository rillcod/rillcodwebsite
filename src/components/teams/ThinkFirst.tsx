'use client';

import { useState } from 'react';
import { hasTried } from '@/lib/learning/tried';
import type { Ask } from '@/lib/teams/team-work';

const SIDE = 'min-h-11 rounded-xl border border-border bg-card px-4 text-sm font-semibold disabled:opacity-60';

/** Help in small steps: a clue that asks, then a question about what they wrote. The example comes last, because it is easy to copy. */
export function ThinkFirst({ id, token, step, item, tried }: { id: string; token: string; step: string; item: Ask; tried: string }) {
  const [open, setOpen] = useState(false);
  const [example, setExample] = useState(false);
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState<{ about: string; words: string } | null>(null);
  const send = (words: string) => fetch(`/api/my-team/${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ step, help: item.key, ...(words ? { tried: words } : {}) }) });

  const start = () => { setOpen(true); void send('').catch(() => undefined); };
  const look = async () => {
    if (!hasTried(tried)) { setAsked({ about: tried, words: 'Write what you think first, even one line. Then I can ask you about it.' }); return; }
    setBusy(true);
    try {
      const res = await send(tried);
      const json = await res.json().catch(() => ({}));
      setAsked({ about: tried, words: json.data?.question ?? 'Read your answer to a friend. What do they still want to know?' });
    } catch {
      setAsked({ about: tried, words: 'Read your answer to a friend. What do they still want to know?' });
    } finally { setBusy(false); }
  };

  if (!open) return <button type="button" onClick={start} className="min-h-11 text-sm font-semibold text-primary">Help me think</button>;
  return (
    <div id={id} className="space-y-3 rounded-2xl border border-sky-500/50 bg-sky-500/10 p-4">
      <p><strong>Think:</strong> {item.think}</p>
      <div aria-live="polite">{asked && <p className="kid-pop" key={asked.words}><strong>Now think:</strong> {asked.words}</p>}</div>
      {example && <p className="border-t border-sky-500/40 pt-3"><strong>Another team wrote:</strong> {item.hint} <span className="block text-sm text-muted-foreground">Yours will be different. Write what is true for your team.</span></p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || (asked !== null && asked.about === tried)} onClick={() => void look()} className={SIDE}>{busy ? 'Reading your answer…' : 'Ask me about my answer'}</button>
        {!example && <button type="button" onClick={() => setExample(true)} className={SIDE}>Show an example</button>}
      </div>
    </div>
  );
}
