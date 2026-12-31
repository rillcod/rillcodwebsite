'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeftIcon, ChatBubbleLeftRightIcon, PhoneIcon } from '@/lib/icons';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { FIELD } from '@/components/parents/PhoneContacts';
import { Block, day } from '@/components/crm/Block';
import { ContactDeals, ContactFiles, type Deal, type SavedFile } from '@/components/crm/ContactExtras';
import { ContactStory, type StoryItem, type Visits } from '@/components/crm/ContactStory';
import { EditContact, JoinChild } from '@/components/crm/ContactWindows';
import { FollowUps, type Task } from '@/components/crm/FollowUps';
import { ask, why } from '@/lib/crm/ask';
import { canWrite, isQuiet, phoneOf, phoneShown, realEmail, SOURCES, stepOf, stepOfOne, stepWord, whoIs, type CrmContact } from '@/lib/crm/contact-list';
import { CRM_PIPELINE_STAGE_META, crmContactTypeFromRole, type CrmPipelineStage } from '@/lib/crm/stages';

type Child = { id: string; full_name: string; school_name?: string; grade_level?: string; section_class?: string; relationship?: string; user_id?: string };
const ALSO: Record<string, string> = { full_name: 'Name', email: 'Email', phone: 'Phone', school_name: 'School', class_name: 'Class' };
const NONE: Visits = { count: 0, last: null };

/** One person on one page: how to reach them, their children, what to do next, and what has happened. */
export function ContactPage({ contact: c, told, isAdmin, onBack, onWrite, onChange, onReplaced, onRemoved, onTasks }: {
  contact: CrmContact; /** Goes up when a message was sent, so the history is read again. */ told: number; isAdmin: boolean;
  onBack: () => void; onWrite: () => void; onChange: (change: Partial<CrmContact>) => void;
  /** An enquiry became part of a parent's account. */ onReplaced: (contact: CrmContact) => void; onRemoved: () => void; onTasks: () => void;
}) {
  const [children, setChildren] = useState<Child[]>([]);
  const [story, setStory] = useState<StoryItem[]>([]), [visits, setVisits] = useState<Visits>(NONE);
  const [tasks, setTasks] = useState<Task[]>([]), [files, setFiles] = useState<SavedFile[]>([]), [deals, setDeals] = useState<Deal[]>([]);
  const [stepNote, setStepNote] = useState(''), [savedNote, setSavedNote] = useState('');
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  const [open, setOpen] = useState<'edit' | 'join' | null>(null);
  const id = encodeURIComponent(c.id), step = stepOf(c), phone = phoneOf(c);

  const readStory = useCallback(async () => { const r = await ask(`/api/crm/timeline?contact_id=${id}`); setStory(r.timeline ?? []); setVisits(r.visits ?? NONE); }, [id]);
  const readPerson = useCallback(async () => { const r = await ask(`/api/crm/contacts/${id}`); setChildren(r.children ?? []); setStepNote(r.pipeline?.pipeline_notes ?? ''); setSavedNote(r.pipeline?.pipeline_notes ?? ''); }, [id]);
  const readTasks = useCallback(async () => { setTasks((await ask(`/api/crm/tasks?contact_id=${id}`)).data ?? []); }, [id]);
  useEffect(() => {
    let here = true;
    const parts = [readStory(), readPerson(), readTasks(), ask(`/api/crm/attachments?contact_id=${id}`).then((r) => setFiles(r.attachments ?? [])), ask(`/api/crm/opportunities?contact_id=${id}`).then((r) => setDeals(r.opportunities ?? []))];
    void Promise.allSettled(parts).then((all) => { if (!here) return; setLoading(false); if (all.some((p) => p.status === 'rejected')) setProblem('Some of this page could not be loaded. Go back and open it again.'); });
    return () => { here = false; };
  }, [id, told, readStory, readPerson, readTasks]);

  const run = async (work: () => Promise<void>) => { setBusy(true); setProblem(''); try { await work(); } catch (error) { setProblem(why(error)); } finally { setBusy(false); } };
  const saveStep = (stage: CrmPipelineStage, note = savedNote) => run(async () => {
    await ask('/api/crm/contacts', 'PATCH', { contact_id: c.id, contact_type: crmContactTypeFromRole(c.role), contact_name: c.full_name, stage, pipeline_notes: note.trim() || null });
    setSavedNote(note); onChange({ pipeline_stage: stage });
  });
  const quiet = () => run(async () => { await ask('/api/crm/contacts', 'PATCH', { contact_id: c.id, quiet: !isQuiet(c) }); onChange({ metadata: { ...c.metadata, quiet: !isQuiet(c) } }); });
  const convert = () => run(async () => onReplaced((await ask(`/api/crm/contacts/${id}/convert`, 'POST')).contact));
  const remove = () => { if (confirm(`Delete ${c.full_name} from your contacts? This cannot be undone.`)) void run(async () => { await ask(`/api/customer-book/${id}`, 'DELETE'); onRemoved(); }); };

  const facts = [['Came from', c.source ? SOURCES[c.source] ?? c.source.replace(/_/g, ' ') : ''], ['Class', c.section_class], ['Saved on', day(c.created_at)], ['Labels', (c.metadata?.tags ?? []).join(', ')], ['Note', c.metadata?.notes]].filter(([, value]) => value);
  const also = (c.metadata?.also_said ?? []) as Array<{ field: string; value: string }>;
  const extra = `${PLAIN_BUTTON} w-full sm:w-auto`;

  return (
    <div className="space-y-4 text-foreground">
      <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary"><ArrowLeftIcon className="size-5" /> All contacts</button>

      <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><h2 className="break-words text-2xl font-bold">{c.full_name}</h2>{step && <span className={`rounded-full px-3 py-1 text-sm font-semibold ${stepWord(step).color}`}>{stepOfOne(step)}</span>}</div>
        <p className="mt-1 break-words text-sm text-muted-foreground">{[whoIs(c.role), c.school_name].filter(Boolean).join(', ')}</p>
        <p className="mt-2 break-words text-base">{phoneShown(c) || 'No phone number'}{realEmail(c) && <span className="block break-all text-sm">{c.email}</span>}</p>
        {isQuiet(c) && <p className="mt-2 text-sm font-semibold text-amber-900 dark:text-amber-300">They asked us to stop writing.</p>}
        {c.past_family && <p className="mt-2 text-sm">Past family. This changes by itself if a child comes back.</p>}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:flex">
          {canWrite(c) && <button type="button" onClick={onWrite} className={`${MAIN_BUTTON} min-h-12 gap-2`}><ChatBubbleLeftRightIcon className="size-5" /> Write</button>}
          {phone && <a href={`tel:${phone}`} className={`${PLAIN_BUTTON} min-h-12 gap-2 px-5`}><PhoneIcon className="size-5" /> Call</a>}
        </div>
        <details className="mt-2">
          <summary className="mb-3 inline-flex min-h-11 cursor-pointer items-center rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground marker:content-none after:ml-2 after:text-muted-foreground after:content-['▾'] hover:border-primary/60">Change or remove</summary>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <button type="button" className={extra} onClick={() => setOpen('edit')}>Change details</button>
            {['parent', 'lead'].includes(c.role) && <button type="button" disabled={busy} className={extra} onClick={() => void quiet()}>{isQuiet(c) ? 'Allow messages again' : 'They asked us to stop writing'}</button>}
            {c.role === 'lead' && <button type="button" disabled={busy} className={extra} onClick={() => void convert()}>Join to their parent account</button>}
            {c.role === 'school' && <Link className={extra} href={`/dashboard/partnerships?school=${encodeURIComponent(c.school_name || c.full_name)}`}>Open the partnership</Link>}
            {isAdmin && c.role === 'lead' && <button type="button" disabled={busy} className={`${extra} text-rose-700 dark:text-rose-300`} onClick={remove}>Delete</button>}
          </div>
        </details>
      </section>
      {problem && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm font-semibold text-rose-800 dark:text-rose-200">{problem}</p>}

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <div className="min-w-0 space-y-4">
          {(c.role === 'parent' || children.length > 0) && (
            <Block title={children.length === 1 ? 'Child' : 'Children'} action={c.role === 'parent' && <button type="button" className={PLAIN_BUTTON} onClick={() => setOpen('join')}>Join a child</button>}>
              {children.length ? <ul className="divide-y divide-border">{children.map((child) => <li key={child.id} className="py-2.5 text-sm first:pt-0 last:pb-0"><b className="block break-words text-base">{child.full_name}</b><span className="break-words text-muted-foreground">{[child.grade_level, child.section_class !== child.grade_level && child.section_class, child.school_name].filter(Boolean).join(', ')}</span>{!child.user_id && <span className="block font-semibold text-amber-900 dark:text-amber-300">Not matched to a learner yet</span>}</li>)}</ul>
                : <p className="text-sm text-muted-foreground">{loading ? 'Opening…' : 'No child is joined to this parent yet.'}</p>}
            </Block>
          )}

          <FollowUps contact={c} tasks={tasks} onChange={(next) => { setTasks(next); onTasks(); }} />

          <Block title="Where they are with us">
            <div role="group" aria-label="Where they are with us" className="flex flex-wrap gap-2">
              {CRM_PIPELINE_STAGE_META.map((s) => <button key={s.value} type="button" disabled={busy} aria-pressed={step === s.value} onClick={() => { if (step !== s.value) void saveStep(s.value); }} className={`min-h-11 rounded-full px-4 text-sm font-semibold disabled:opacity-60 ${step === s.value ? `${s.color} ring-2 ring-current` : 'border border-border bg-background hover:bg-muted'}`}>{s.label}</button>)}
            </div>
            <label className="block text-sm font-medium">Why, if it helps<textarea rows={2} value={stepNote} onChange={(e) => setStepNote(e.target.value)} className={FIELD} /></label>
            {stepNote.trim() !== savedNote.trim() && <button type="button" disabled={busy} className={MAIN_BUTTON} onClick={() => void saveStep(step ?? 'prospect', stepNote)}>Save</button>}
          </Block>
        </div>

        <div className="min-w-0 space-y-4">
          <ContactStory contact={c} items={story} visits={visits} loading={loading} onAdded={() => void readStory().catch((error) => setProblem(why(error)))} />
          <section className="rounded-2xl border border-border bg-card px-4 text-sm sm:px-5">
            <details open={also.length > 0}>
              <summary className="min-h-12 cursor-pointer py-3.5 font-semibold">More about them</summary>
              <div className="space-y-3 pb-4">
                {facts.length ? <dl className="space-y-2">{facts.map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="whitespace-pre-wrap break-words font-medium">{value}</dd></div>)}</dl> : <p className="text-muted-foreground">Nothing more is saved.</p>}
                {also.length > 0 && <div className="rounded-xl bg-amber-500/10 p-3"><b>They also gave</b><ul>{also.map((s) => <li key={`${s.field}:${s.value}`} className="break-words">{ALSO[s.field] ?? s.field}: {s.value}</li>)}</ul><p className="mt-1 text-muted-foreground">We kept the first answer. If one of these is right, use Change details.</p></div>}
              </div>
            </details>
            <ContactFiles contact={c} files={files} onChange={setFiles} />
            <ContactDeals contact={c} deals={deals} onChange={setDeals} />
          </section>
        </div>
      </div>
      {open === 'edit' && <EditContact contact={c} onClose={() => setOpen(null)} onSaved={(change) => { setOpen(null); onChange(change); }} />}
      {open === 'join' && <JoinChild parent={c} onClose={() => setOpen(null)} onJoined={() => { setOpen(null); void readPerson().catch((error) => setProblem(why(error))); }} />}
    </div>
  );
}
