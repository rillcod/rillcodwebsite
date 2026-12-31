'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ContactList } from '@/components/crm/ContactList';
import { ContactPage } from '@/components/crm/ContactPage';
import { AddContact, TidyContacts } from '@/components/crm/ContactWindows';
import type { Task } from '@/components/crm/FollowUps';
import { WriteToContacts } from '@/components/crm/WriteToContacts';
import { useOfficeOptional, useOfficeReload } from '@/components/office/OfficeContext';
import { useOfficeAdminRedirect } from '@/components/office/useOfficeAdminRedirect';
import { useAuth } from '@/contexts/auth-context';
import { getSessionBoundary, isStudentInCurrentSession } from '@/lib/academic/session-scope';
import { ask, why } from '@/lib/crm/ask';
import { NO_FILTERS, realEmail, type ContactFilters, type CrmContact } from '@/lib/crm/contact-list';

/** The person who is open is in the address, so the phone's own Back button goes back to the list. */
function goTo(contact: string | null, replace = false) {
  const url = new URL(window.location.href);
  if (contact) url.searchParams.set('contact', contact); else url.searchParams.delete('contact');
  window.history[replace ? 'replaceState' : 'pushState'](null, '', `${url.pathname}${url.search}`);
}

export default function ContactsPage() {
  const { profile } = useAuth();
  const office = useOfficeOptional();
  const redirecting = useOfficeAdminRedirect({ workspace: 'crm' });
  const params = useSearchParams();
  const openId = params.get('contact'), asked = params.get('search') ?? '';
  const isAdmin = profile?.role === 'admin', isStaff = isAdmin || profile?.role === 'teacher';

  const [contacts, setContacts] = useState<CrmContact[]>([]);
  const [elsewhere, setElsewhere] = useState<CrmContact | null>(null);
  const [filters, setFilters] = useState<ContactFilters>({ ...NO_FILTERS, search: asked });
  const [source, setSource] = useState('all'), [everyone, setEveryone] = useState(false), [session, setSession] = useState(true);
  const [more, setMore] = useState({ list: '', upTo: 0 });
  const [late, setLate] = useState<Task[]>([]);
  const [busy, setBusy] = useState(true), [problem, setProblem] = useState('');
  const [writing, setWriting] = useState<{ people: CrmContact[]; start: string } | null>(null), [told, setTold] = useState(0);
  const [open, setOpen] = useState<'add' | 'tidy' | null>(null);
  const boundary = useMemo(() => getSessionBoundary(), []);
  const top = useRef<HTMLDivElement>(null), was = useRef<string | null>(null), fromList = useRef(false), newest = useRef(0);

  const load = useCallback(async () => {
    const turn = ++newest.current;
    setBusy(true); setProblem('');
    try {
      const { contacts: list } = await ask(`/api/crm/contacts?role=${everyone ? 'everyone' : 'all'}&source=${source}`);
      // A slower, older answer must not replace a newer one.
      if (turn === newest.current) setContacts(list ?? []);
    } catch (error) { if (turn === newest.current) setProblem(`Your contacts could not be loaded. ${why(error)}`); } finally { if (turn === newest.current) setBusy(false); }
  }, [everyone, source]);
  const loadLate = useCallback(() => ask('/api/crm/tasks?mine=1&overdue=1').then((r) => setLate(r.data ?? [])).catch(() => { /* the list itself still opens */ }), []);
  const ready = isStaff && !redirecting;
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the list when the page opens or its source changes
  useEffect(() => { if (ready) void load(); }, [ready, load]);
  useEffect(() => { if (ready) void loadLate(); }, [ready, loadLate]);
  const opened = useRef(false);
  useOfficeReload(['inbox', 'cases'], () => { if (opened.current) void load(); opened.current = true; });

  // Somebody reached from another page may not be in this list.
  const inList = contacts.find((c) => c.id === openId);
  const contact = inList ?? (elsewhere?.id === openId ? elsewhere : null);
  useEffect(() => {
    if (!ready || !openId || contact || busy) return;
    ask(`/api/crm/contacts/${encodeURIComponent(openId)}`).then((r) => setElsewhere({ ...r.contact, pipeline_stage: r.pipeline?.stage }))
      .catch((error) => { setProblem(`This contact could not be opened. ${why(error)}`); goTo(null, true); });
  }, [ready, openId, contact, busy]);

  // Opens at the top, and comes back to the same place in the list.
  const showing = contact?.id ?? null;
  useEffect(() => {
    if (showing) top.current?.scrollIntoView({ block: 'start' });
    else if (was.current) document.getElementById(`contact-${was.current}`)?.scrollIntoView({ block: 'center' });
    was.current = showing;
  }, [showing]);

  const openPerson = (id: string) => { fromList.current = true; goTo(id); };
  const back = () => { if (fromList.current) { fromList.current = false; window.history.back(); } else goTo(null, true); };
  const change = (id: string, next: Partial<CrmContact>) => {
    const apply = (c: CrmContact) => (c.id === id ? { ...c, ...next } : c);
    setContacts((now) => now.map(apply)); setElsewhere((now) => (now ? apply(now) : now));
    office?.notifyOfficeChange('crm');
  };
  const write = (people: CrmContact[]) => {
    const [one] = people, past = people.length === 1 ? one.past_family : filters.step === 'churned';
    setWriting({ people, start: past ? 'come-back' : people.length > 1 ? 'reengage' : one.role === 'school' ? 'partnership' : one.role === 'parent' ? 'parent' : 'reengage' });
  };

  if (redirecting) return <p className="p-6 text-sm text-muted-foreground">Opening Contacts…</p>;
  if (!isStaff) return <p className="p-6 text-sm font-semibold text-foreground">Contacts are for staff only.</p>;

  const shown = session ? contacts.filter((c) => c.role !== 'student' || isStudentInCurrentSession(c as never, boundary)) : contacts;
  return (
    <div ref={top} className={`min-w-0 scroll-mt-20 ${office ? '' : 'mx-auto max-w-6xl p-4'}`}>
      {openId ? (contact
        ? <ContactPage key={contact.id} contact={contact} told={told} isAdmin={isAdmin} onBack={back} onWrite={() => write([contact])} onChange={(next) => change(contact.id, next)}
            onReplaced={(next) => { setContacts((now) => [next, ...now.filter((c) => c.id !== contact.id && c.id !== next.id)]); goTo(next.id, true); office?.notifyOfficeChange('crm'); }}
            onRemoved={() => { setContacts((now) => now.filter((c) => c.id !== contact.id)); setElsewhere(null); back(); office?.notifyOfficeChange('crm'); }}
            onTasks={() => { void loadLate(); office?.notifyOfficeChange('crm'); }} />
        : <p role="status" className="py-12 text-center text-sm text-muted-foreground">Opening…</p>)
        : <ContactList all={shown} filters={filters} onFilters={setFilters} source={source} onSource={setSource} everyone={everyone} onEveryone={setEveryone}
            session={session} onSession={setSession} sessionLabel={boundary.periodLabel} late={late} more={more} onMore={setMore} busy={busy} problem={problem} onRefresh={() => { void load(); void loadLate(); }}
            onOpen={(c) => openPerson(c.id)} onOpenId={openPerson} onWrite={write} onAdd={isAdmin ? () => setOpen('add') : undefined} onTidy={isAdmin ? () => setOpen('tidy') : undefined} />}
      {open === 'add' && <AddContact onClose={() => setOpen(null)} onAdded={(c) => { setOpen(null); setContacts((now) => [c, ...now]); openPerson(c.id); office?.notifyOfficeChange('crm'); }} />}
      {open === 'tidy' && <TidyContacts onClose={() => setOpen(null)} onDone={() => { void load(); office?.notifyOfficeChange('crm'); }} />}
      {writing && <WriteToContacts {...writing} hasEmail={realEmail} onClose={() => setWriting(null)} onSent={() => setTold((n) => n + 1)} />}
    </div>
  );
}
