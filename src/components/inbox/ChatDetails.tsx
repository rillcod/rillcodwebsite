'use client';

import { useEffect, useState } from 'react';
import { FamilyProfile } from '@/components/parents/FamilyProfile';
import { PLAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';
import type { InboxChat } from '@/lib/inbox/types';
import { chatPhone } from '@/lib/inbox/types';
import { ask, chatUrl, FIELD, whatsAppLink, words } from './parts';

/** `datetime-local` works in the reader's own clock, not in world time. */
const forInput = (iso?: string | null) => { if (!iso) return ''; const date = new Date(iso); return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };

export function ChatDetails({ chat, role, meId, onEmail, onClose, onChange, onDeleted }: {
  chat: InboxChat; role: string; meId: string; onEmail: () => void; onClose: () => void; onChange: () => void; onDeleted: () => void;
}) {
  const staff = ['admin', 'teacher', 'school'].includes(role);
  const officeWork = staff && chat.kind === 'office' && chat.role !== 'admin';
  const canGive = officeWork && role !== 'teacher';
  const [people, setPeople] = useState<Array<{ id: string; name: string }>>([]);
  const [due, setDue] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [about, setAbout] = useState(false);
  const [name, setName] = useState(chat.name);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState<'' | 'delete' | 'report'>('');

  useEffect(() => {
    if (canGive) ask('/api/inbox/contacts?staff=1').then((json) => setPeople(json.data)).catch((cause) => setNote(words(cause)));
    if (officeWork) ask(`/api/inbox/conversation-meta?conversation_id=${chat.id}`).then(({ data }) => { setDue(forInput(data?.sla_due_at)); setUrgent(data?.priority === 'high'); }).catch(() => {});
  }, [chat.id, canGive, officeWork]);

  const run = async (work: () => Promise<unknown>, said: string) => {
    setBusy(true); setNote('');
    try { await work(); setNote(said); onChange(); return true; } catch (cause) { setNote(words(cause)); return false; } finally { setBusy(false); }
  };
  const remind = (nextDue: string, nextUrgent: boolean) => {
    setDue(nextDue); setUrgent(nextUrgent);
    void run(() => ask('/api/inbox/conversation-meta', 'PATCH', { conversation_id: chat.id, priority: nextUrgent ? 'high' : 'medium', sla_due_at: nextDue ? new Date(nextDue).toISOString() : null }), 'Saved.');
  };
  const facts: Array<[string, string | null | undefined]> = [['Who', chat.about], ['WhatsApp number', chat.phone && `+${chat.phone.replace(/^\+/, '')}`], ['Email', chat.email]];

  return (
    <Sheet title={chat.name} onClose={onClose}>
      <dl className="divide-y divide-border rounded-2xl border border-border px-3">
        {facts.filter(([, value]) => value).map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-2.5"><dt className="shrink-0 text-muted-foreground">{label}</dt><dd className="break-words text-right font-semibold [overflow-wrap:anywhere]">{value}</dd></div>)}
      </dl>
      {staff && chat.role !== 'admin' && (chat.phone || chat.email) && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {chat.phone && <a href={`tel:+${chat.phone.replace(/\D/g, '')}`} className={PLAIN_BUTTON}>Call</a>}
          {chat.phone && <a href={whatsAppLink(chat.phone)} target="_blank" rel="noopener noreferrer" className={PLAIN_BUTTON}>WhatsApp</a>}
          {chat.email && <button type="button" onClick={onEmail} className={PLAIN_BUTTON}>Email</button>}
        </div>
      )}
      {(role === 'admin' || role === 'teacher') && ['parent', 'external'].includes(chat.role) && chatPhone(chat.phone) && <button type="button" onClick={() => setAbout(true)} className={PLAIN_BUTTON}>About this family</button>}
      {about && <FamilyProfile phone={chatPhone(chat.phone)!} onClose={() => setAbout(false)} />}
      {officeWork && !chat.person_id && (
        <form className="space-y-1" onSubmit={(event) => { event.preventDefault(); void run(() => ask('/api/inbox/contact', 'PATCH', { conversation_id: chat.id, full_name: name }), 'Name saved.'); }}>
          <label htmlFor="chat-name" className="font-semibold">Name for this number</label>
          <div className="flex gap-2"><input id="chat-name" value={name} onChange={(event) => setName(event.target.value)} className={FIELD} /><button type="submit" disabled={busy || !name.trim() || name === chat.name} className={PLAIN_BUTTON}>Save</button></div>
        </form>
      )}
      {canGive && (
        <label className="block space-y-1 font-semibold">Who answers this chat?
          <select value={chat.answered_by ?? ''} disabled={busy} onChange={(event) => void run(() => ask('/api/inbox/assign', 'PATCH', { conversation_id: chat.id, staff_id: event.target.value || null }), 'Saved.')} className={`${FIELD} font-normal`}>
            <option value="">Nobody yet</option>
            <option value={meId}>Me</option>
            {people.filter((person) => person.id !== meId).map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
            {chat.answered_by && chat.answered_by !== meId && !people.some((person) => person.id === chat.answered_by) && <option value={chat.answered_by}>{chat.answered_by_name}</option>}
          </select>
        </label>
      )}
      {officeWork && (
        <div className="space-y-2">
          <label className="block space-y-1 font-semibold">Remind us to answer by<input type="datetime-local" value={due} disabled={busy} onChange={(event) => remind(event.target.value, urgent)} className={`${FIELD} font-normal`} /></label>
          <label className="flex min-h-11 items-center gap-3 font-semibold"><input type="checkbox" checked={urgent} disabled={busy} onChange={(event) => remind(due, event.target.checked)} className="h-5 w-5 accent-primary" />This one is urgent</label>
        </div>
      )}
      {note && <p role="status" className="font-medium">{note}</p>}
      <div className="space-y-2 border-t border-border pt-3">
        {sure === 'report' ? (
          <div className="space-y-2"><p>Tell the office that something in this chat is not safe or not right?</p><div className="flex gap-2">
            <button type="button" disabled={busy} className={PLAIN_BUTTON} onClick={async () => { if (await run(() => ask('/api/progression/communication-reports', 'POST', { target_conversation_id: chat.id, reason: 'conversation_safety_concern', details: `Reported from the inbox (${chat.kind})` }), 'Thank you. The office will look at it.')) setSure(''); }}>Yes, tell the office</button>
            <button type="button" className={PLAIN_BUTTON} onClick={() => setSure('')}>No</button></div></div>
        ) : <button type="button" onClick={() => setSure('report')} className="min-h-11 font-semibold text-foreground hover:underline">Report a problem in this chat</button>}
        {role === 'admin' && (sure === 'delete' ? (
          <div className="space-y-2"><p>Delete this chat and every message in it? It cannot be brought back.</p><div className="flex gap-2">
            <button type="button" disabled={busy} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-destructive px-4 text-sm font-semibold text-destructive-foreground disabled:opacity-50" onClick={async () => { if (await run(() => ask(chat.kind === 'office' ? `/api/inbox/conversation?id=${chat.id}` : chatUrl(chat), 'DELETE'), 'Deleted.')) onDeleted(); }}>Yes, delete it</button>
            <button type="button" className={PLAIN_BUTTON} onClick={() => setSure('')}>Keep it</button></div></div>
        ) : <button type="button" onClick={() => setSure('delete')} className="block min-h-11 font-semibold text-destructive hover:underline">Delete this chat</button>)}
      </div>
    </Sheet>
  );
}
