'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { Ask } from '@/lib/teams/team-work';
import { ThinkFirst } from './ThinkFirst';

const FIELD = 'w-full rounded-xl border border-border bg-background px-3 py-3 text-base text-foreground';
type Question = Ask & { answer: string; who: string | null };

/** The team answers the step on its own page. Every answer saves by itself when they leave the box. */
export function TeamWork({ token, step, asks }: { token: string; step: string; asks: Question[] }) {
  const router = useRouter();
  const [words, setWords] = useState<Record<string, string>>(() => Object.fromEntries(asks.map((item) => [item.key, item.answer])));
  const saved = useRef(words);
  const [note, setNote] = useState<{ words: string; bad?: boolean } | null>(null);
  const ready = asks.every((item) => words[item.key]?.trim());
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ words: string; good?: boolean } | null>(null);
  const [opened, setOpened] = useState<{ next: string | null } | null>(null);
  // Coming back to the page shows what the teacher or another phone has done since.
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') router.refresh(); };
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [router]);
  // Another phone's answer comes in, but never over something being typed here.
  const incoming = JSON.stringify(asks.map((item) => [item.key, item.answer]));
  useEffect(() => {
    setWords((old) => {
      const next = { ...old };
      for (const [key, answer] of JSON.parse(incoming) as Array<[string, string]>) if ((old[key] ?? '') === (saved.current[key] ?? '')) { next[key] = answer; saved.current = { ...saved.current, [key]: answer }; }
      return next;
    });
  }, [incoming]);

  const save = async (key: string, value: string) => {
    if (value.trim() === (saved.current[key] ?? '').trim()) return;
    setNote({ words: 'Saving…' });
    try {
      const res = await fetch(`/api/my-team/${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ step, answers: { [key]: value } }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'That was not saved. Please try again.');
      saved.current = { ...saved.current, [key]: value };
      setNote({ words: 'Saved' });
    } catch (error) {
      setNote({ words: error instanceof TypeError ? 'No internet. Your words are still here. Tap Save when it is back.' : (error as Error).message, bad: true });
    }
  };
  /** The system reads the step and opens the next one when it is sure. */
  const finish = async () => {
    setBusy(true); setSaid(null);
    try {
      for (const item of asks) await save(item.key, words[item.key] ?? '');
      const res = await fetch(`/api/my-team/${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ step, finished: true }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'That did not work. Please try again.');
      if (json.data.open) setOpened({ next: json.data.next });
      else setSaid({ words: json.data.say, good: json.data.say.startsWith('Well done') });
    } catch (error) {
      setSaid({ words: error instanceof TypeError ? 'No internet. Try again when it is back.' : (error as Error).message });
    } finally { setBusy(false); }
  };
  const saveAll = async () => { for (const item of asks) await save(item.key, words[item.key] ?? ''); };

  if (opened) return (
    <div role="status" className="team-cheer space-y-3 rounded-2xl border-2 border-emerald-600 bg-emerald-500/10 p-5 text-center">
      <p aria-hidden="true" className="text-5xl">🎉</p>
      <p className="text-xl font-bold">Step finished!</p>
      <button type="button" onClick={() => router.refresh()} className="min-h-12 w-full rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground">{opened.next ? `Go on: ${opened.next}` : 'See our work'}</button>
    </div>
  );

  return (
    <div className="space-y-5">
      {asks.map((item, i) => (
        <div key={item.key} className="space-y-2">
          <label htmlFor={`w-${item.key}`} className="block text-lg font-bold">{i + 1}. {item.ask}</label>
          {item.who && <p className="text-sm text-muted-foreground">{item.who} leads this one</p>}
          {item.pick && <div className="flex flex-wrap gap-2">{item.pick.map((choice) => <button key={choice} type="button" aria-pressed={words[item.key] === choice} onClick={() => { setWords((old) => ({ ...old, [item.key]: choice })); void save(item.key, choice); }} className={`min-h-11 rounded-xl border px-3 text-sm font-semibold ${words[item.key] === choice ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card'}`}>{choice}</button>)}</div>}
          {item.number
            ? <input id={`w-${item.key}`} inputMode="numeric" maxLength={5} placeholder={item.hint} value={words[item.key] ?? ''} onChange={(event) => setWords((old) => ({ ...old, [item.key]: event.target.value.replace(/\D/g, '') }))} onBlur={(event) => void save(item.key, event.target.value)} className={`${FIELD} max-w-32`} />
            : <textarea id={`w-${item.key}`} rows={2} maxLength={280} value={words[item.key] ?? ''} onChange={(event) => setWords((old) => ({ ...old, [item.key]: event.target.value }))} onBlur={(event) => void save(item.key, event.target.value)} className={FIELD} />}
          {!item.number && <ThinkFirst id={`h-${item.key}`} token={token} step={step} item={item} tried={words[item.key] ?? ''} />}
        </div>
      ))}
      {note?.bad && <button type="button" onClick={() => void saveAll()} className="min-h-12 w-full rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground">Save</button>}
      <p role="status" className={note?.bad ? 'font-semibold' : 'text-sm text-muted-foreground'}>{note?.words ?? 'Your answers save by themselves.'}</p>
      {said && <p role="status" className={`rounded-xl border-2 p-4 text-base font-medium ${said.good ? 'border-emerald-600 bg-emerald-500/10' : 'border-amber-500 bg-amber-500/10'}`}>{said.words}</p>}
      {ready && !note?.bad && <button type="button" disabled={busy} onClick={() => void finish()} className="min-h-12 w-full rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground disabled:opacity-60">{busy ? 'Reading your work…' : 'We finished this step'}</button>}
    </div>
  );
}
