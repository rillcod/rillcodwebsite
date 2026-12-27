'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { MAIN_BUTTON, PLAIN_BUTTON } from './PeopleList';
import { Sheet } from './Sheet';
import { loginText, whatsappShare, type SharedLogin } from '@/lib/people/login-share';

export type SendAction = 'activate' | 'resend' | 'send' | 'receipt' | 'balance';
export type SendTo = { studentRowId: string; name: string; school: string; email: string; parentEmail?: string | null; phone?: string | null };

const WORDS: Record<SendAction, { title: string; tells: string; button: string; url: string }> = {
  activate: { title: 'Make a login and send it', tells: 'A login is made for this learner, joined to the parent, and sent to them. Their card is made too.', button: 'Make and send', url: '/api/students/activate' },
  resend: { title: 'New password and send', tells: 'A new password is made and sent. The old password stops working.', button: 'Make and send', url: '/api/students/activate' },
  send: { title: 'Send the login again', tells: 'The password stays the same. It goes to the parent by WhatsApp and email.', button: 'Send', url: '/api/students/send-credentials' },
  receipt: { title: 'Send the receipt', tells: 'The receipt for the payment we have confirmed goes to the parent by email.', button: 'Send', url: '/api/students/send-receipt' },
  balance: { title: 'Send what is left to pay', tells: 'A friendly reminder of the balance goes to the parent by email.', button: 'Send', url: '/api/students/send-balance' },
};

/** Asks once, says who it goes to, then shows what was sent. */
export function SendLogin({ action, to, onClose, onSent }: { action: SendAction; to: SendTo; onClose: () => void; onSent: (login: SharedLogin | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ message: string; login: SharedLogin | null } | null>(null);
  const [problem, setProblem] = useState('');
  const words = WORDS[action];

  async function go() {
    setBusy(true);
    setProblem('');
    try {
      const makes = action === 'activate' || action === 'resend';
      const res = await fetch(words.url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: to.studentRowId, ...(makes ? { forceResend: action === 'resend' } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'It could not be sent. Please try again.');
      const via = [data.whatsapp ? 'WhatsApp' : null, !makes && data.email ? 'email' : null].filter(Boolean).join(' and ');
      const login = makes && data.email ? { name: to.name, email: String(data.email), password: data.tempPassword ?? null, parentEmail: data.parentLogin?.email ?? null, parentPassword: data.parentLogin?.password ?? null } : null;
      setSent({ message: data.message || (via ? `Sent by ${via}.` : 'Sent.'), login });
      onSent(login);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'It could not be sent. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const text = sent?.login ? loginText(sent.login, window.location.origin) : '';
  return (
    <Sheet above title={words.title} note={[to.name, to.school].filter(Boolean).join(' · ')} onClose={onClose} foot={sent ? <>
      {text && <button type="button" className={PLAIN_BUTTON} onClick={() => void navigator.clipboard.writeText(text).then(() => toast.success('Login copied'), () => toast.error('Could not copy'))}>Copy login</button>}
      {text && <a href={whatsappShare(text)} target="_blank" rel="noopener noreferrer" className={PLAIN_BUTTON}>Share on WhatsApp</a>}
      <button type="button" className={MAIN_BUTTON} onClick={onClose}>Done</button>
    </> : <>
      <button type="button" className={PLAIN_BUTTON} disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className={MAIN_BUTTON} disabled={busy} onClick={() => void go()}>{busy ? 'Sending…' : words.button}</button>
    </>}>
      {sent ? <>
        <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-3 font-semibold">{sent.message}</p>
        {text && <p className="select-all whitespace-pre-wrap break-all rounded-xl border border-border bg-background p-3">{text}</p>}
      </> : <>
        <p>{words.tells}</p>
        <p className="break-all text-muted-foreground">Goes to: <span className="font-semibold text-foreground">{[to.parentEmail || to.email || 'no email saved', action === 'receipt' || action === 'balance' ? null : to.phone].filter(Boolean).join(' · ')}</span></p>
        {problem && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-3">{problem}</p>}
      </>}
    </Sheet>
  );
}
