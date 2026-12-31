'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { WriteToGroups } from '@/components/messages/WriteToGroups';
import { ClassGroup } from '@/components/parents/ClassGroup';
import { useBook } from '@/components/parents/PhoneContacts';
import { TypeNumber } from '@/components/parents/TypeNumber';
import { ChevronDownIcon } from '@/lib/icons';
import { confirmParentHref, parentState, splitByParent, type ParentRow, type ParentState } from '@/lib/parents/class-parents';

const BUTTON = 'inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl px-3 text-sm font-bold disabled:opacity-50';

const groupTitle: Record<'results' | ParentState, string> = { results: 'Results to send', missing: 'No number yet', waiting: 'Not confirmed yet', confirmed: 'Confirmed' };

/** The one place in a class for parents: writing to them, their numbers, their results and their WhatsApp group. */
export function ClassParents({ classId, className, students, canChange, startOpen = false, onRefresh }: {
  classId: string;
  className: string;
  students: ParentRow[];
  canChange: boolean;
  /** Set when a "send to parents" button led here. */
  startOpen?: boolean;
  onRefresh: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(startOpen);
  const [sent, setSent] = useState<string[]>([]);
  const [writing, setWriting] = useState(false);
  const own = useBook({ classId });
  const boxRef = useRef<HTMLElement | null>(null);
  const sentKey = `result-links-sent:${classId}`;
  const [busy, setBusy] = useState<string | null>(null);
  const [notFamily, setNotFamily] = useState<string[]>([]);
  const [editing, setEditing] = useState<{ id: string; phone: string } | null>(null);
  const groups = useMemo(() => splitByParent(students), [students]);
  const questions = canChange
    ? students.filter((s) => !s.parent_verified && (s.family_options?.length ?? 0) > 0 && !notFamily.includes(s.id))
    : [];
  // Asking a parent to confirm and sending a result are remembered apart, so one never hides the other.
  const mark = (s: ParentRow) => `${s.id}:${s.has_published_report ? 'result' : 'ask'}`;
  const toSend = groups.confirmed.filter((s) => s.has_published_report && !sent.includes(mark(s)));

  useEffect(() => {
    if (!startOpen) return;
    setOpen(true);
    boxRef.current?.scrollIntoView({ block: 'start' });
  }, [startOpen]);

  // WhatsApp takes over the phone each time, and the page may reload on the way back.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(sentKey) || 'null');
      if (saved && Date.now() - saved.at < 14 * 24 * 60 * 60 * 1000) setSent(saved.ids);
    } catch { /* nothing remembered */ }
  }, [sentKey]);

  function markSent(id: string) {
    const ids = [...new Set([...sent, id])];
    setSent(ids);
    try { localStorage.setItem(sentKey, JSON.stringify({ at: Date.now(), ids })); } catch { /* still marked on this screen */ }
  }

  if (students.length === 0) return null;

  async function save(id: string, url: string, method: string, body: unknown, done: string) {
    setBusy(id);
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not save. Please try again.');
      toast.success(json.joined ? `${done} We know this parent already, so the child is joined to them.` : done);
      setEditing(null);
      await Promise.all([onRefresh(), own.load()]);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save. Please try again.');
      return false;
    } finally {
      setBusy(null);
    }
  }

  const origin = typeof window === 'undefined' ? 'https://www.rillcod.com' : window.location.origin;
  const counts = [
    toSend.length > 0 && `${toSend.length} ${toSend.length === 1 ? 'result' : 'results'} to send`,
    `${groups.confirmed.length} confirmed`,
    groups.waiting.length > 0 && `${groups.waiting.length} to confirm`,
    groups.missing.length > 0 && `${groups.missing.length} with no number`,
  ].filter(Boolean).join(', ');

  const place = own.book?.place ?? null;
  const people = (own.book?.contacts ?? []).filter((c) => !c.quiet && c.onWhatsApp).map((c) => ({ phone: c.phone, name: c.name }));
  const parts = ([['results', toSend], ['missing', groups.missing], ['waiting', groups.waiting], ['confirmed', groups.confirmed.filter((s) => !toSend.includes(s))]] as const).filter(([, rows]) => rows.length > 0);

  return (
    <section ref={boxRef} id="class-parents" aria-label="Parents" className="scroll-mt-24 overflow-hidden rounded-2xl border border-border bg-card">
      <div className="px-3 py-2 sm:px-4">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-h-11 w-full items-center justify-between gap-3 text-left">
        <span className="min-w-0">
          <span className="block text-base font-bold text-foreground">Parents</span>
          <span className="block text-sm text-muted-foreground">{counts}</span>
        </span>
        <ChevronDownIcon className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {canChange && place && (
        <div className="mb-1 mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={() => setWriting(true)} className={`${BUTTON} bg-emerald-700 text-white hover:bg-emerald-800`}>Write to parents</button>
          {groups.missing.length > 0 && !open && <button type="button" onClick={() => setOpen(true)} className={`${BUTTON} border border-border text-foreground`}>Type {groups.missing.length} missing {groups.missing.length === 1 ? 'number' : 'numbers'}</button>}
        </div>
      )}
      {writing && place && (
        <WriteToGroups
          groups={place.kind === 'class' && place.group && place.groupId ? [{ id: place.groupId, name: className, link: place.group, school_id: own.book?.classes[0]?.school_id ?? null, can_change: own.canChange }] : []}
          room={{ id: classId, name: className, schoolId: own.book?.classes[0]?.school_id ?? null, people, missing: own.book?.missing.length ?? 0 }}
          onClose={() => setWriting(false)}
        />
      )}

      {questions.map((s) => (
        <div key={s.id} className="mt-2 rounded-xl bg-primary/5 p-3">
          {s.family_options![0].formName ? (
            <p className="text-sm text-foreground">
              Is <b>{s.family_options!.map((o) => o.parentName).join(' or ')}</b> the parent of <b>{s.full_name}</b>?
              <span className="mt-0.5 block text-xs text-muted-foreground">Their consent form names {s.family_options![0].formName}.</span>
            </p>
          ) : (
            <p className="text-sm text-foreground">
              Is <b>{s.full_name}</b> in the same family as{' '}
              <b>{s.family_options!.map((o) => o.siblingName).join(' or ')}</b>?
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {s.family_options!.map((o) => (
              <button
                key={o.parentId}
                type="button"
                disabled={busy !== null}
                onClick={() => void save(s.id, '/api/parent-claim/links', 'POST', { parentId: o.parentId, studentUserId: s.id }, `${s.full_name} is now joined to ${o.parentName}.`)}
                className={`${BUTTON} bg-primary text-primary-foreground`}
              >
                {busy === s.id ? 'Saving…' : s.family_options!.length === 1 && o.formName ? 'Yes' : `Yes, parent is ${o.parentName}`}
              </button>
            ))}
            <button type="button" onClick={() => setNotFamily((list) => [...list, s.id])} className={`${BUTTON} border border-border text-muted-foreground`}>No</button>
          </div>
        </div>
      ))}

      {open && parts.map(([part, rows]) => (
        <div key={part} className="mt-3">
        <h4 className="text-sm font-bold text-foreground">{groupTitle[part]} <span className="font-normal text-muted-foreground">({rows.length})</span></h4>
        <ul className="divide-y divide-border">
          {rows.map((s) => {
            const state = parentState(s);
            const href = confirmParentHref(s, className, origin);
            const wasSent = sent.includes(mark(s));
            const next = !wasSent && (state === 'waiting' || (state === 'confirmed' && s.has_published_report));
            return (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="truncate text-sm font-semibold text-foreground">{s.full_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {[wasSent && 'Message opened', state === 'confirmed' ? `✓ ${s.parent_name?.trim() || 'Parent confirmed'}` : state === 'waiting' ? s.parent_phone : !canChange && 'No number yet'].filter(Boolean).join(', ')}
                  </p>
                </div>
                {canChange && state === 'missing' ? (
                  <TypeNumber name={s.full_name} onSave={(phone, parent) => save(s.id, `/api/classes/${classId}/intake`, 'PATCH', { student_id: s.id, parent_phone: phone, parent_name: parent }, `Number saved for ${s.full_name}.`)} />
                ) : editing?.id === s.id ? (
                  <form
                    className="flex w-full gap-2 sm:w-auto"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void save(s.id, `/api/classes/${classId}/intake`, 'PATCH', { student_id: s.id, parent_phone: editing.phone.trim() }, 'Number saved.');
                    }}
                  >
                    <input
                      type="tel"
                      autoFocus
                      aria-label={`Parent number for ${s.full_name}`}
                      placeholder="0803 123 4567"
                      value={editing.phone}
                      onChange={(e) => setEditing({ id: s.id, phone: e.target.value })}
                      className="min-h-10 min-w-0 flex-1 rounded-xl border border-border bg-background px-3 text-base text-foreground sm:w-40 sm:text-sm"
                    />
                    <button type="submit" disabled={busy !== null || editing.phone.replace(/\D/g, '').length < 10} className={`${BUTTON} bg-primary text-primary-foreground`}>
                      {busy === s.id ? 'Saving…' : 'Save'}
                    </button>
                    <button type="button" onClick={() => setEditing(null)} className={`${BUTTON} border border-border text-muted-foreground`}>Cancel</button>
                  </form>
                ) : (
                  <div className="flex gap-2">
                    {canChange && state !== 'confirmed' && (
                      <button type="button" onClick={() => setEditing({ id: s.id, phone: s.parent_phone || '' })} className={`${BUTTON} border border-border text-foreground`}>
                        Change
                      </button>
                    )}
                    {href && (
                      <a href={href} target="_blank" rel="noopener noreferrer" onClick={() => markSent(mark(s))} className={`${BUTTON} ${next ? 'bg-emerald-700 text-white hover:bg-emerald-800' : 'border border-border text-foreground'}`}>
                        {wasSent ? 'Send again' : state === 'waiting' ? 'Ask on WhatsApp' : s.has_published_report ? 'Send result' : 'Send results link'}
                      </a>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        </div>
      ))}
      </div>
      <ClassGroup classId={classId} className={className} own={own} />
    </section>
  );
}
