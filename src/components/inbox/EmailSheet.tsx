'use client';

import { useState } from 'react';
import { MAIN_BUTTON } from '@/components/people/PeopleList';
import { Sheet } from '@/components/people/Sheet';
import { brandContact } from '@/config/brand';
import { ask, FIELD, words } from './parts';

export function EmailSheet({ to, name, toOffice, onClose }: { to?: string | null; name?: string; toOffice: boolean; onClose: () => void }) {
  const [form, setForm] = useState({ to: toOffice ? brandContact.email : to ?? '', subject: '', body: '', cc: '' });
  const [copy, setCopy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm((now) => ({ ...now, [key]: event.target.value }));
  const send = async () => {
    if (!form.to.trim() || !form.subject.trim() || !form.body.trim()) { setError('Fill in who it is for, what it is about, and your message.'); return; }
    setBusy(true); setError('');
    try { await ask('/api/inbox/email', 'POST', { ...form, to_name: toOffice ? 'Rillcod office' : name ?? '' }); setSent(true); } catch (cause) { setError(words(cause)); } finally { setBusy(false); }
  };
  if (sent) return <Sheet title="Email sent" onClose={onClose} foot={<button type="button" onClick={onClose} className={MAIN_BUTTON}>Done</button>}><p>Your email went to {toOffice ? 'the Rillcod office' : name || form.to}.</p></Sheet>;
  return (
    <Sheet title={toOffice ? 'Email the office' : 'Write an email'} note={toOffice ? 'We reply to your own email.' : name} onClose={onClose}
      foot={<button type="button" onClick={() => void send()} disabled={busy} className={MAIN_BUTTON}>{busy ? 'Sending…' : 'Send email'}</button>}>
      {!toOffice && <label className="block space-y-1 font-semibold">Email address<input type="email" value={form.to} onChange={set('to')} placeholder="name@gmail.com" className={`${FIELD} font-normal`} /></label>}
      <label className="block space-y-1 font-semibold">What is it about?<input value={form.subject} onChange={set('subject')} className={`${FIELD} font-normal`} /></label>
      <label className="block space-y-1 font-semibold">Message<textarea rows={7} value={form.body} onChange={set('body')} className={`${FIELD} py-2.5 font-normal`} /></label>
      {!toOffice && (copy
        ? <label className="block space-y-1 font-semibold">Send a copy to<input type="email" value={form.cc} onChange={set('cc')} className={`${FIELD} font-normal`} /></label>
        : <button type="button" onClick={() => setCopy(true)} className="min-h-11 font-semibold text-primary hover:underline">Send a copy to someone else</button>)}
      {error && <p role="alert" className="font-medium">{error}</p>}
    </Sheet>
  );
}
