'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ChatDetails } from '@/components/inbox/ChatDetails';
import { ChatList } from '@/components/inbox/ChatList';
import { ChatWindow } from '@/components/inbox/ChatWindow';
import { EmailSheet } from '@/components/inbox/EmailSheet';
import { NewMessage } from '@/components/inbox/NewMessage';
import { ask, FIELD, words } from '@/components/inbox/parts';
import { useOfficeOptional } from '@/components/office/OfficeContext';
import { useOfficeAdminRedirect } from '@/components/office/useOfficeAdminRedirect';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';
import { useAuth } from '@/contexts/auth-context';
import type { InboxChat } from '@/lib/inbox/types';

const STAFF = ['admin', 'teacher', 'school'];
const EVERY = 30_000;

/** A parent with no number yet is asked once, beside the message box. They can write without it. */
function AskNumber({ onSaved }: { onSaved: () => void }) {
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setNote('');
    try { await ask('/api/inbox/profile', 'PATCH', { phone }); onSaved(); } catch (cause) { setNote(words(cause)); setBusy(false); }
  };
  return (
    <form className="space-y-1 rounded-2xl border border-border bg-muted/40 p-3" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <label htmlFor="my-number" className="text-sm font-semibold">Your WhatsApp number, so we can reach you</label>
      <div className="flex gap-2"><input id="my-number" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="0803 123 4567" className={FIELD} /><button type="submit" disabled={busy || !phone.trim()} className={PLAIN_BUTTON}>Save</button></div>
      {note && <p role="alert" className="text-sm font-medium">{note}</p>}
    </form>
  );
}

export default function InboxPage() {
  const { profile, loading: signingIn, refreshProfile } = useAuth();
  const office = useOfficeOptional();
  const redirecting = useOfficeAdminRedirect({ workspace: 'inbox', section: 'chats' });
  const linked = useSearchParams().get('conversation');
  const [chats, setChats] = useState<InboxChat[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState('');
  const [followed, setFollowed] = useState('');
  const [sheet, setSheet] = useState<'' | 'new' | 'details' | 'email'>('');
  const [numberSaved, setNumberSaved] = useState(false);
  const role = profile?.role ?? '';
  const staff = STAFF.includes(role);

  const load = useCallback(async (quiet = false) => {
    try { setChats((await ask<{ data: InboxChat[] }>('/api/inbox')).data); setError(''); }
    catch (cause) { if (!quiet) setError(words(cause)); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if (!profile?.id || redirecting) return;
    void load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(true); }, EVERY);
    return () => clearInterval(timer);
  }, [profile?.id, redirecting, load]);

  // A link from a notification opens its own chat, whoever it is with.
  useEffect(() => {
    if (linked && linked !== followed && chats.some((chat) => chat.id === linked)) { setOpenId(linked); setFollowed(linked); }
  }, [linked, followed, chats]);

  if (signingIn || redirecting || !profile) return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;

  const open = chats.find((chat) => chat.id === openId);
  const changed = () => { void load(true); office?.notifyOfficeChange('inbox'); };
  const started = async ({ id }: { id: string }) => { await load(true); setOpenId(id); setSheet(''); };
  const askNumber = role === 'parent' && !profile.phone?.trim() && !numberSaved;

  return (
    <div className="flex h-full min-h-0 w-full flex-1 overflow-hidden bg-background text-foreground">
      <section aria-label="All chats" className={`${open ? 'hidden md:flex' : 'flex'} w-full min-w-0 flex-col border-border bg-card md:w-80 md:shrink-0 md:border-r lg:w-96`}>
        <ChatList chats={chats} openId={openId} staff={staff && role !== 'teacher'} loading={loading} error={error} onOpen={(chat) => setOpenId(chat.id)} onNew={() => setSheet('new')} onRetry={() => { setLoading(true); void load(); }} />
      </section>
      <section aria-label={open ? `Chat with ${open.name}` : 'Chat'} className={`${open ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
        {open ? (
          <ChatWindow key={open.id} chat={open} staff={staff && open.role !== 'admin'} onBack={() => setOpenId('')} onDetails={() => setSheet('details')} onChange={changed}
            above={askNumber ? <AskNumber onSaved={() => { setNumberSaved(true); void refreshProfile?.(); }} /> : undefined} />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
            <p className="max-w-sm text-sm text-muted-foreground">{chats.length ? 'Choose a chat to read it.' : staff ? 'Write to parents, learners, teachers and schools from here.' : 'Write to the Rillcod office or to a teacher. We reply here.'}</p>
            <button type="button" onClick={() => setSheet('new')} className={MAIN_BUTTON}>New message</button>
          </div>
        )}
      </section>
      {sheet === 'new' && <NewMessage role={role} onOpen={started} onEmail={() => { setOpenId(''); setSheet('email'); }} onClose={() => setSheet('')} />}
      {sheet === 'details' && open && <ChatDetails chat={open} role={role} meId={profile.id} onEmail={() => setSheet('email')} onClose={() => setSheet('')} onChange={changed} onDeleted={() => { setOpenId(''); setSheet(''); void load(true); }} />}
      {sheet === 'email' && <EmailSheet to={open?.email} name={open?.name} toOffice={!staff} onClose={() => setSheet('')} />}
    </div>
  );
}
