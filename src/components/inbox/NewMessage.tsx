'use client';

import { useEffect, useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';
import { chatPhone, type ChatKind, type InboxPerson } from '@/lib/inbox/types';
import { ask, Face, FIELD, words } from './parts';

const GROUPS: Array<[string, string]> = [['all', 'Everyone'], ['parent', 'Parents'], ['student', 'Learners'], ['teacher', 'Teachers'], ['school', 'Schools'], ['admin', 'Office'], ['external', 'Not on the app']];

/** Pick a person and start writing. The right kind of chat is worked out from who they are. */
export function NewMessage({ role, onOpen, onEmail, onClose }: {
  role: string; onOpen: (chat: { kind: ChatKind; id: string }) => void; onEmail: () => void; onClose: () => void;
}) {
  const staff = ['admin', 'teacher', 'school'].includes(role);
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('all');
  const [people, setPeople] = useState<InboxPerson[] | null>(null);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const json = await ask(`/api/inbox/contacts?role=${group}&q=${encodeURIComponent(search)}`);
        if (!live) return;
        setPeople(json.data); setTotal(json.total); setCounts(json.counts ?? {}); setError('');
      } catch (cause) { if (live) { setPeople([]); setError(words(cause)); } }
    }, search ? 300 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [search, group]);

  const go = async (key: string, open: () => Promise<{ kind: ChatKind; id: string }>) => {
    if (busy) return;
    setBusy(key); setError('');
    try { onOpen(await open()); } catch (cause) { setError(words(cause)); setBusy(''); }
  };
  const phone = staff ? chatPhone(search) : null;
  const known = phone && people?.some((person) => chatPhone(person.phone) === phone);
  const groups = GROUPS.filter(([key]) => key === 'all' || counts[key]);

  return (
    <Sheet title="New message" note={staff ? 'Choose who to write to.' : 'Write to the office or to a teacher.'} onClose={onClose}>
      {role !== 'admin' && (
        <button type="button" disabled={!!busy} onClick={() => void go('office', async () => (await ask('/api/inbox', 'POST')).data)}
          className="flex w-full items-center gap-3 rounded-2xl border border-primary bg-primary/5 p-3 text-left hover:bg-primary/10 disabled:opacity-60">
          <Face name="Rillcod Office" small />
          <span className="min-w-0"><span className="block text-base font-bold">Rillcod office</span><span className="block text-sm text-muted-foreground">Payments, logins, classes and anything else</span></span>
        </button>
      )}
      {(staff || total > 5 || search) && <input type="search" aria-label="Search for a person" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={staff ? 'Name, child, school or phone number' : 'Search by name'} className={FIELD} />}
      {staff && groups.length > 2 && (
        <select aria-label="Which people to show" value={group} onChange={(event) => setGroup(event.target.value)} className={FIELD}>
          {groups.map(([key, label]) => <option key={key} value={key}>{label}{key === 'all' ? '' : ` (${counts[key].toLocaleString()})`}</option>)}
        </select>
      )}
      {error && <p role="alert" className="font-medium text-foreground">{error}</p>}
      {phone && !known && (
        <button type="button" disabled={!!busy} onClick={() => void go('number', async () => ({ kind: 'office', id: (await ask('/api/inbox/conversation', 'POST', { phone_number: phone })).data.id }))} className={`${MAIN_BUTTON} w-full`}>
          {busy === 'number' ? 'Opening…' : `Write to +${phone}`}
        </button>
      )}
      {people === null ? <p className="py-4 text-muted-foreground">Loading…</p>
        : people.length === 0 ? (!phone && !error && <p className="py-4 text-muted-foreground">{search ? 'Nobody matches.' : staff ? 'Nobody to show yet.' : 'No teacher is joined to the class yet. Write to the office.'}</p>)
          : (
            <ul className="divide-y divide-border rounded-2xl border border-border">
              {people.map((person) => (
                <li key={person.id}>
                  <button type="button" disabled={!!busy} onClick={() => void go(person.id, async () => person.chat_id ? { kind: 'office', id: person.chat_id } : (await ask('/api/inbox/threads', 'POST', { person_id: person.id })).data)}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted disabled:opacity-60">
                    <Face name={person.name} small />
                    <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{person.name}</span><span className="block truncate text-xs text-muted-foreground">{person.about}</span></span>
                    {busy === person.id && <span className="text-xs text-muted-foreground">Opening…</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
      {people && total > people.length && <p className="text-muted-foreground">Showing {people.length} of {total.toLocaleString()}. Type a name to find anyone else.</p>}
      <button type="button" onClick={onEmail} className={`${PLAIN_BUTTON} w-full`}>{staff ? 'Write an email instead' : 'Email the office instead'}</button>
    </Sheet>
  );
}
