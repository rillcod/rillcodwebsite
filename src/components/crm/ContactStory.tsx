'use client';

import { useState } from 'react';
import { MAIN_BUTTON } from '@/components/people/PeopleList';
import { FIELD } from '@/components/parents/PhoneContacts';
import { ask, why } from '@/lib/crm/ask';
import { NOTE_KINDS, storyWord, type CrmContact } from '@/lib/crm/contact-list';
import { crmContactTypeFromRole } from '@/lib/crm/stages';
import { Block, day } from '@/components/crm/Block';

export type StoryItem = { id: string; channel: 'crm' | 'whatsapp' | 'inapp'; type: string; direction: string; content: string; created_at: string; actor?: string };
export type Visits = { count: number; last: string | null };
const AT_FIRST = 6;

/** Everything said and done with this person, newest first, and the box to write the next note. */
export function ContactStory({ contact, items, visits, loading, onAdded }: { contact: CrmContact; items: StoryItem[]; visits: Visits; loading: boolean; onAdded: () => void }) {
  const [text, setText] = useState(''), [kind, setKind] = useState('note'), [from, setFrom] = useState('outbound');
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [all, setAll] = useState(false);
  const save = async () => {
    setBusy(true); setProblem('');
    try {
      await ask('/api/crm/interactions', 'POST', { contact_id: contact.id, contact_type: crmContactTypeFromRole(contact.role), contact_name: contact.full_name, type: kind, direction: from, content: text.trim() });
      setText(''); setKind('note'); setFrom('outbound'); onAdded();
    } catch (error) { setProblem(why(error)); } finally { setBusy(false); }
  };
  const shown = all ? items : items.slice(0, AT_FIRST);
  return (
    <Block title="What has happened">
      <div className="space-y-3 text-sm">
        <label className="block"><span className="sr-only">Write a note</span><textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a note, such as what you agreed on the phone" className={FIELD} /></label>
        {text.trim() && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-0 flex-1 basis-36 font-medium">This was a<select value={kind} onChange={(e) => setKind(e.target.value)} className={FIELD}>{NOTE_KINDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            {kind !== 'note' && <label className="min-w-0 flex-1 basis-36 font-medium">Who started it?<select value={from} onChange={(e) => setFrom(e.target.value)} className={FIELD}><option value="outbound">We did</option><option value="inbound">They did</option></select></label>}
            <button type="button" disabled={busy} onClick={() => void save()} className={MAIN_BUTTON}>{busy ? 'Saving…' : 'Save note'}</button>
          </div>
        )}
        {problem && <p role="alert" className="text-destructive">{problem}</p>}
      </div>
      {loading ? <p role="status" className="py-4 text-sm text-muted-foreground">Opening…</p> : !items.length ? <p className="py-2 text-sm text-muted-foreground">Nothing is written here yet.</p> : (
        <ol className="space-y-4 border-l-2 border-border pl-4">
          {shown.map((item) => (
            <li key={item.id} className="relative text-sm">
              <span aria-hidden className={`absolute -left-[1.4rem] top-1.5 size-2.5 rounded-full ring-4 ring-card ${item.direction === 'inbound' ? 'bg-amber-500' : item.channel === 'whatsapp' ? 'bg-emerald-600' : 'bg-primary'}`} />
              <p className="text-muted-foreground"><b className="text-foreground">{storyWord(item.type)}</b>{item.type !== 'note' && item.direction === 'inbound' ? ' from them' : ''}, {day(item.created_at)}{item.channel === 'crm' && item.actor ? `, ${item.actor}` : ''}</p>
              <p className="mt-0.5 whitespace-pre-wrap break-words">{item.content}</p>
            </li>
          ))}
        </ol>
      )}
      {items.length > AT_FIRST && <button type="button" onClick={() => setAll(!all)} className="min-h-11 text-sm font-semibold text-primary">{all ? 'Show the newest only' : `Show all ${items.length}`}</button>}
      {visits.count > 0 && <p className="border-t border-border pt-3 text-sm text-muted-foreground">Used their account {visits.count === 1 ? 'once' : `${visits.count} times`}, last on {day(visits.last)}.</p>}
    </Block>
  );
}
