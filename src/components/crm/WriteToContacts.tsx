'use client';

import { useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';
import { fillFor, READY_MESSAGES, type FamilyChild } from '@/lib/crm/family-message';
import { crmContactTypeFromRole } from '@/lib/crm/stages';
import { manualWhatsAppUrl } from '@/lib/whatsapp/approval';

export type WriteTo = { id: string; full_name: string; email?: string; phone?: string; phone_number?: string; role: string; school_name?: string; family?: FamilyChild[] };
const FIELD = 'mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-base text-foreground outline-none focus:border-primary';
/** The mail service sends one at a time, so a long list goes in steps. */
const AT_ONCE = 25;

/** One window for writing to one contact or to everybody shown. Each family gets its own child's name. */
export function WriteToContacts({ people, start, hasEmail, onClose, onSent }: {
  people: WriteTo[]; start: string; hasEmail: (person: WriteTo) => boolean; onClose: () => void; onSent?: () => void;
}) {
  const first = READY_MESSAGES.find((row) => row.id === start) ?? READY_MESSAGES[0];
  const one = people.length === 1 ? people[0] : null;
  const fit = (text: string) => (one ? fillFor(text, one) : text);
  const [ready, setReady] = useState(first.id);
  const [subject, setSubject] = useState(fit(first.subject));
  const [body, setBody] = useState(fit(first.body));
  const [days, setDays] = useState(first.followUp);
  const [done, setDone] = useState<string[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const [opened, setOpened] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');

  const withEmail = people.filter(hasEmail);
  const next = withEmail.filter((person) => !done.includes(person.id) && !failed.includes(person.id)).slice(0, AT_ONCE);
  const withPhone = people.filter((person) => person.phone || person.phone_number);
  const empty = /^(Programme|Starts|Price):\s*$/m.test(body);

  const choose = (id: string) => {
    const message = READY_MESSAGES.find((row) => row.id === id);
    if (!message) return;
    setReady(id); setSubject(fit(message.subject)); setBody(fit(message.body)); setDays(message.followUp); setSure(false); setNote(''); setProblem('');
  };
  const send = async () => {
    if (!subject.trim() || !body.trim()) { setProblem('Please write a subject and a message.'); return; }
    if (empty) { setProblem('Please fill the programme, the start day and the price, or remove those lines.'); return; }
    if (!one && !sure) { setSure(true); return; }
    setBusy(true); setSure(false); setProblem(''); setNote('');
    const sent: string[] = [], bad: string[] = []; let why = '';
    for (const person of next) {
      try {
        const res = await fetch('/api/crm/email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          to: person.email, subject: fillFor(subject, person).trim(), message: fillFor(body, person).trim(),
          contact_id: person.id, contact_name: person.full_name, contact_type: crmContactTypeFromRole(person.role), follow_up_days: days,
        }) });
        if (res.ok) sent.push(person.id);
        else { bad.push(person.id); why = (await res.json().catch(() => ({}))).error ?? ''; }
      } catch { bad.push(person.id); }
    }
    setDone((now) => [...now, ...sent]); setFailed((now) => [...now, ...bad]); setBusy(false);
    if (sent.length) { setNote(one ? 'Email sent.' : `${sent.length} ${sent.length === 1 ? 'email' : 'emails'} sent.`); onSent?.(); }
    if (bad.length) setProblem(one ? why || 'The email was not sent. Please try again.' : `${bad.length} did not go. Those addresses may be wrong: ${people.filter((person) => bad.includes(person.id)).slice(0, 5).map((person) => person.full_name).join(', ')}.`);
  };
  /** Runs on the tap itself, so the phone lets WhatsApp open. A note is kept on the contact. */
  const whatsApp = (person: WriteTo) => {
    setOpened((now) => [...new Set([...now, person.id])]);
    void fetch('/api/crm/interactions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      contact_id: person.id, contact_type: crmContactTypeFromRole(person.role), contact_name: person.full_name, type: 'whatsapp', direction: 'outbound', content: fillFor(body, person).trim(),
    }) }).then((res) => { if (!res.ok) throw new Error(); onSent?.(); }).catch(() => setProblem('WhatsApp opened, but we could not keep a note of it.'));
  };
  const Chat = ({ person }: { person: WriteTo }) => (
    <a href={manualWhatsAppUrl(String(person.phone || person.phone_number), fillFor(body, person))} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${person.full_name}`}
      onClick={(event) => { if (empty) { event.preventDefault(); setProblem('Please fill the programme, the start day and the price, or remove those lines.'); return; } whatsApp(person); }}
      className={one ? MAIN_BUTTON : PLAIN_BUTTON}>{opened.includes(person.id) ? 'Opened ✓' : 'WhatsApp'}</a>
  );

  return (
    <Sheet title={one ? `Write to ${one.full_name}` : `Write to ${people.length} people`} onClose={onClose}
      note={one ? one.family?.length ? one.family.map((child) => [child.name, child.school].filter(Boolean).join(', ')).join(' · ') : undefined : 'Each family gets its own message with their child’s name.'}
      foot={<>
        {one && withPhone.length > 0 && <Chat person={one} />}
        {next.length > 0 && <button type="button" disabled={busy} className={one && withPhone.length ? PLAIN_BUTTON : MAIN_BUTTON} onClick={() => void send()}>
          {busy ? 'Sending…' : one ? 'Send email' : sure ? `Yes, send ${next.length}` : `Email ${next.length}${withEmail.length - done.length - failed.length > next.length ? ' now' : ''}`}</button>}
      </>}>
      <label className="block font-medium">Message
        <select className={FIELD} value={ready} onChange={(event) => choose(event.target.value)}>
          <optgroup label="For families whose child left">{READY_MESSAGES.filter((row) => row.past).map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}</optgroup>
          <optgroup label="Others">{READY_MESSAGES.filter((row) => !row.past).map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}</optgroup>
        </select>
      </label>
      {withEmail.length > 0 && <label className="block font-medium">Email subject<input className={FIELD} value={subject} onChange={(event) => setSubject(event.target.value)} /></label>}
      <label className="block font-medium">What to say<textarea aria-label="What to say" rows={9} className={FIELD} value={body} onChange={(event) => setBody(event.target.value)} /></label>
      {!one && <details><summary className="min-h-11 cursor-pointer py-3 font-semibold">See how it looks for {people[0].full_name}</summary><p className="whitespace-pre-wrap break-words rounded-xl border border-border bg-background p-3">{fillFor(body, people[0])}</p></details>}
      {withEmail.length > 0 && <label className="block font-medium">Remind me to follow up<select className={FIELD} value={days} onChange={(event) => setDays(Number(event.target.value))}><option value={0}>No</option>{[2, 3, 5, 7].map((n) => <option key={n} value={n}>In {n} days</option>)}</select></label>}
      {note && <p role="status">{note}</p>}
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
      {!one && withPhone.length > 0 && (
        <details open={!withEmail.length}>
          <summary className="min-h-11 cursor-pointer py-3 font-semibold">Send by WhatsApp ({withPhone.length})</summary>
          <ul className="divide-y divide-border rounded-xl border border-border">{withPhone.map((person) => (
            <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <span className="min-w-0 flex-1 break-words"><b className="font-medium">{person.full_name}</b>{person.family?.length ? <span className="block text-muted-foreground">{person.family.map((child) => child.name).join(', ')}</span> : null}</span>
              <Chat person={person} />
            </li>
          ))}</ul>
        </details>
      )}
      {!withEmail.length && !withPhone.length && <p className="text-muted-foreground">No email or phone number is saved here.</p>}
    </Sheet>
  );
}
