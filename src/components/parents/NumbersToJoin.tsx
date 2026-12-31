'use client';

import { useCallback, useEffect, useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import type { ReplyChild } from '@/lib/consent/reply-families';
import { call, FIELD, many, said } from './PhoneContacts';

const shortClass = (name: string) => name.split(' · ').slice(1).join(' · ') || name;
const REPLIES = '/api/consent-forms/replies';

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!res.ok) throw new Error('not sent');
}

/**
 * Parents who gave a number and a child's name, where the system could not be certain which learner it is.
 * Certain ones join by themselves at night, so this is short, and gone when nobody is left.
 */
export function NumbersToJoin({ given, onChange }: { /** The page around it already read the list, and gives the heading. */ given?: ReplyChild[]; onChange?: () => Promise<void> } = {}) {
  const [read, setList] = useState<ReplyChild[]>([]);
  const list = given ?? read;
  const [klass, setKlass] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const load = useCallback(async () => {
    if (onChange) return onChange();
    try { setList((await call(REPLIES)).children ?? []); } catch (cause) { setProblem(said(cause)); }
  }, [onChange]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the list when the page opens
  useEffect(() => { if (!onChange) void load(); }, [load, onChange]);
  const asked = list.filter((c) => !c.alone), certain = list.filter((c) => c.alone), sure = certain.length;

  const joinCertain = async () => {
    setBusy('certain'); setProblem(''); setNote('');
    try {
      const { joined } = await call(REPLIES, { action: 'sure' });
      setNote(`${joined} ${joined === 1 ? 'child is' : 'children are'} now with their parent.`);
      await load();
    } catch (cause) { setProblem(said(cause)); } finally { setBusy(''); }
  };

  const act = async (c: ReplyChild, body: Record<string, unknown>, done: string) => {
    setBusy(c.key); setProblem(''); setNote('');
    try {
      const result = await call(REPLIES, { leadId: c.leadId, childIndex: c.childIndex, ...body });
      // A parent with an email gets the login made in the same step, as on the form itself.
      if (result.account) {
        const made = await call(`/api/consent-forms/leads/${c.leadId}/create-portal-account`, { classId: body.classId, child_index: c.childIndex });
        if (!made.studentsOnboarded) throw new Error(`${c.childName} is already in the school. Choose them from the names shown.`);
      }
      // A parent whose account was made just now has not seen the login yet.
      const learner = c.looksLike.find((l) => l.id === body.learnerId);
      let more = '';
      if (body.action === 'join' && learner?.shouldBe && learner.classId) await send(`/api/classes/${learner.classId}/enroll`, 'PATCH', { updateStudent: { studentId: learner.id, grade: learner.shouldBe } }).then(() => { more += ` Class changed to ${learner.shouldBe}.`; }).catch(() => { more += ' The class was not changed. Please change it on the class page.'; });
      if (result.newParent) await send(`/api/consent-forms/leads/${c.leadId}/create-portal-account`, 'PUT').then(() => { more += ' The login is sent.'; }).catch(() => { more += ' The login was not sent. Send it from Accounts.'; });
      setNote(done + more);
      await load();
    } catch (cause) { setProblem(said(cause)); } finally { setBusy(''); }
  };

  if (!list.length && !note && !problem) return null;
  return (
    <section className={given ? 'text-foreground' : 'rounded-2xl border border-border bg-card p-3 text-foreground'}>
      {!given && <h2 className="text-sm font-bold">{asked.length ? `${many(asked.length, 'number')} with no child yet` : 'Numbers from forms'}</h2>}
      {sure > 0 && <p className="mt-0.5 text-sm text-muted-foreground">{sure === 1 ? '1 child is' : `${sure} children are`} matched for certain, and will be joined to {sure === 1 ? 'the' : 'their'} parent tonight without you.</p>}
      {sure > 0 && <details className="rounded-xl bg-muted/50 px-3">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-primary">See who, or join now</summary>
        <ul className="space-y-2 pb-3 text-sm">{certain.map((c) => <li key={c.key} className="break-words"><b>{c.parentName || 'Parent'}</b>, parent of {c.looksLike[0]?.name ?? c.childName}{c.looksLike[0]?.grade ? `, ${c.looksLike[0].grade}` : ''}<span className="block text-muted-foreground">The form says {c.childName}.</span></li>)}</ul>
        <button type="button" disabled={!!busy} className={`${MAIN_BUTTON} mb-3`} onClick={() => void joinCertain()}>{busy === 'certain' ? 'Joining…' : sure === 1 ? 'Join this one now' : `Join these ${sure} now`}</button>
      </details>}
      {note && <p role="status" className="mt-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">{note}</p>}
      {problem && <p role="alert" className="mt-2 text-sm text-destructive">{problem}</p>}
      <ul className="mt-1 divide-y divide-border">
        {asked.map((c) => {
          const chosen = klass[c.key] ?? c.classId ?? '';
          return (
            <li key={c.key} className="space-y-2 py-3 text-sm">
              <p className="break-words"><b>{c.parentName || 'A parent'}</b><span className="text-muted-foreground">{[c.phone, c.schoolName].filter(Boolean).map((x) => `, ${x}`).join('')}</span><span className="block">wrote this child on the form: <b>{c.childName}</b>{c.grade ? `, ${c.grade} now` : ''}</span>{c.note && <span className="mt-1 block text-muted-foreground">{c.note}</span>}</p>
              {c.looksLike.length > 0 && (
                <div className="flex flex-wrap items-center gap-2"><span className="w-full font-semibold">{c.looksLike.length === 1 ? 'Is this the child?' : 'Which one is this child?'}</span>
                  {c.looksLike.map((l) => <button key={l.id} type="button" disabled={!!busy} className={`${c.looksLike.length === 1 ? MAIN_BUTTON : PLAIN_BUTTON} text-left`} onClick={() => void act(c, { action: l.heldBy ? 'already' : 'join', learnerId: l.id }, l.heldBy ? `${l.name} already has a parent, ${l.heldBy}. The form is closed.` : `${l.name} is now with ${c.parentName || 'this parent'}.`)}>{busy === c.key ? 'Saving…' : `Yes, ${l.name}${l.grade ? `, ${l.grade}` : ''}${l.heldBy ? ` (with ${l.heldBy})` : ''}`}</button>)}
                </div>
              )}
              <details open={!c.looksLike.length}>
                <summary className="min-h-11 cursor-pointer py-3 font-semibold text-primary">{c.looksLike.length ? 'No, a new child' : 'We have no learner by this name'}</summary>
                <div className="flex flex-wrap items-end gap-2">
                  {c.classes.length > 0 && <label className="min-w-0 flex-1 font-medium">Add to<select className={FIELD} value={chosen} onChange={(e) => setKlass((now) => ({ ...now, [c.key]: e.target.value }))}><option value="">Choose a class</option>{[...c.classes].sort((a, b) => Number(b.fits) - Number(a.fits)).map((k) => <option key={k.id} value={k.id}>{shortClass(k.name)}</option>)}</select></label>}
                  {c.classes.length > 0 && <button type="button" disabled={!!busy || !chosen} className={MAIN_BUTTON} onClick={() => void act(c, { action: 'add', classId: chosen }, `${c.childName} is added, with ${c.parentName || 'the parent'}.`)}>{busy === c.key ? 'Saving…' : c.email ? 'Add and send login' : 'Add'}</button>}
                  <button type="button" disabled={!!busy} className={PLAIN_BUTTON} onClick={() => void act(c, { action: 'not_coming' }, `${c.childName} is off this list. The form stays saved.`)}>Not coming</button>
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
