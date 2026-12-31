'use client';

import { useState } from 'react';
import { CheckIcon, TrashIcon } from '@/lib/icons';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { FIELD } from '@/components/parents/PhoneContacts';
import { ask, why } from '@/lib/crm/ask';
import { isLate, type CrmContact } from '@/lib/crm/contact-list';
import { Block, day } from '@/components/crm/Block';

export type Task = { id: string; contact_id: string; contact_name: string; title: string; due_at: string | null; priority: string; status: string; owner_name?: string };

/** What we promised to do for this person, and by when. */
export function FollowUps({ contact, tasks, onChange }: { contact: CrmContact; tasks: Task[]; onChange: (tasks: Task[]) => void }) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState(''), [due, setDue] = useState(''), [priority, setPriority] = useState('normal');
  const [busy, setBusy] = useState(''), [problem, setProblem] = useState('');
  const run = async (key: string, work: () => Promise<void>) => {
    setBusy(key); setProblem('');
    try { await work(); } catch (error) { setProblem(why(error)); } finally { setBusy(''); }
  };
  const add = () => run('add', async () => {
    // Late means the working day is over, not one minute past midnight.
    const { task } = await ask('/api/crm/tasks', 'POST', { contact_id: contact.id, contact_name: contact.full_name, title: title.trim(), due_at: due ? `${due}T17:00:00+01:00` : null, priority });
    onChange([task, ...tasks]); setTitle(''); setDue(''); setPriority('normal'); setAdding(false);
  });
  const tick = (task: Task) => run(task.id, async () => {
    const status = task.status === 'completed' ? 'open' : 'completed';
    await ask('/api/crm/tasks', 'PATCH', { id: task.id, status });
    onChange(tasks.map((t) => (t.id === task.id ? { ...t, status } : t)));
  });
  const remove = (task: Task) => { if (confirm(`Delete "${task.title}"?`)) void run(task.id, async () => { await ask(`/api/crm/tasks?id=${task.id}`, 'DELETE'); onChange(tasks.filter((t) => t.id !== task.id)); }); };
  const row = (task: Task) => {
    const done = task.status === 'completed', late = isLate(task);
    return (
      <li key={task.id} className="flex items-start gap-3 py-2">
        <button type="button" disabled={!!busy} onClick={() => void tick(task)} aria-pressed={done} aria-label={done ? `Not done yet: ${task.title}` : `Done: ${task.title}`} className="grid size-11 shrink-0 place-items-center"><span className={`grid size-6 place-items-center rounded-full border-2 ${done ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-muted-foreground/60'}`}>{done && <CheckIcon className="size-4" />}</span></button>
        <span className="min-w-0 flex-1 pt-2 text-sm">
          <span className={`block break-words font-semibold ${done ? 'text-muted-foreground line-through' : ''}`}>{task.title}</span>
          <span className={late ? 'font-semibold text-rose-700 dark:text-rose-300' : 'text-muted-foreground'}>{[late ? `Late, was for ${day(task.due_at)}` : task.due_at ? `By ${day(task.due_at)}` : '', task.priority === 'high' ? 'urgent' : '', task.owner_name].filter(Boolean).join(', ')}</span>
        </span>
        <button type="button" disabled={!!busy} onClick={() => remove(task)} aria-label={`Delete ${task.title}`} className="grid size-11 shrink-0 place-items-center text-muted-foreground hover:text-rose-700 dark:hover:text-rose-300"><TrashIcon className="size-5" /></button>
      </li>
    );
  };
  const open = tasks.filter((t) => t.status !== 'completed'), done = tasks.filter((t) => t.status === 'completed');
  return (
    <Block title="Follow up" action={!adding && <button type="button" className={PLAIN_BUTTON} onClick={() => setAdding(true)}>Add a reminder</button>}>
      {adding && (
        <form className="space-y-3 text-sm" onSubmit={(event) => { event.preventDefault(); if (title.trim()) void add(); }}>
          <label className="block font-medium">What should we do?<input autoFocus maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Call about the new class" className={FIELD} /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block font-medium">By which day?<input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={FIELD} /></label>
            <label className="block font-medium">How urgent?<select value={priority} onChange={(e) => setPriority(e.target.value)} className={FIELD}><option value="low">Not urgent</option><option value="normal">Normal</option><option value="high">Urgent</option></select></label>
          </div>
          <div className="flex gap-2"><button type="submit" disabled={!title.trim() || !!busy} className={MAIN_BUTTON}>{busy === 'add' ? 'Saving…' : 'Save'}</button><button type="button" onClick={() => setAdding(false)} className={PLAIN_BUTTON}>Cancel</button></div>
        </form>
      )}
      {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
      {open.length > 0 && <ul className="divide-y divide-border">{open.map(row)}</ul>}
      {!open.length && !adding && <p className="text-sm text-muted-foreground">Nothing to do for now.</p>}
      {done.length > 0 && <details><summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-primary">{done.length} done</summary><ul className="divide-y divide-border">{done.map(row)}</ul></details>}
    </Block>
  );
}
