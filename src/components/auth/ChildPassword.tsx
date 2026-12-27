'use client';

import { useState } from 'react';
import Link from 'next/link';

const FIELD = 'mt-1 block min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground';
const BUTTON = 'flex min-h-11 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50';

/** A parent opened the link for their child: a new password, and once only, what we still do not have. */
export function ChildPassword({ token, need, onAgain }: { token: string; need: string[]; onAgain: () => void }) {
  const [said, setSaid] = useState({ password: '', gender: '', date_of_birth: '', full_name: '' });
  const [show, setShow] = useState(false);
  const [wrongName, setWrongName] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; expired?: boolean } | null>(null);
  const [done, setDone] = useState<{ login: string; asked: boolean } | null>(null);
  const put = (key: keyof typeof said) => (e: { target: { value: string } }) => setSaid({ ...said, [key]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch('/api/auth/learner-reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, ...said, full_name: wrongName ? said.full_name : '' }) });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setDone(data);
      else setProblem({ text: data.error || 'It did not work just now. Please try again.', expired: data.expired });
    } catch {
      setProblem({ text: 'Check your internet and try again.' });
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="space-y-3 text-center" role="status">
        <p className="text-lg font-bold text-foreground">The new password is ready</p>
        <p className="text-sm text-muted-foreground">Sign in with <b className="break-all text-foreground">{done.login}</b> and the password you just chose.</p>
        {done.asked && <p className="text-sm text-muted-foreground">We sent your correction to the office to check.</p>}
        <Link href={`/login?type=student&email=${encodeURIComponent(done.login)}`} className={BUTTON}>Sign in as your child</Link>
        <Link href="/login?type=parent" className="flex min-h-11 items-center justify-center text-sm font-semibold text-primary underline underline-offset-4">Open your own parent page</Link>
      </div>
    );
  }
  return (
    <form onSubmit={save} className="space-y-4">
      {problem && <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2.5 text-sm font-medium text-destructive">{problem.text}{problem.expired && <button type="button" onClick={onAgain} className="mt-1 block min-h-11 font-bold underline">Ask for a new link</button>}</div>}
      <label className="block text-sm font-semibold text-foreground">New password
        <input type={show ? 'text' : 'password'} required minLength={8} autoComplete="new-password" value={said.password} onChange={put('password')} className={FIELD} />
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="h-5 w-5" />Show the password. It needs at least 8 characters.</label>
      {need.length > 0 && <p className="border-t border-border pt-4 text-sm font-semibold text-foreground">We do not have this yet. You only fill it once.</p>}
      {need.includes('gender') && <label className="block text-sm font-semibold text-foreground">Gender<select value={said.gender} onChange={put('gender')} className={FIELD}><option value="">Choose</option><option value="male">Boy</option><option value="female">Girl</option></select></label>}
      {need.includes('birthday') && <label className="block text-sm font-semibold text-foreground">Birthday<input type="date" value={said.date_of_birth} onChange={put('date_of_birth')} className={FIELD} /></label>}
      {wrongName
        ? <label className="block text-sm font-semibold text-foreground">What is the child’s correct full name?<input value={said.full_name} onChange={put('full_name')} className={FIELD} /><span className="mt-1 block font-normal text-muted-foreground">The office will check it before it changes.</span></label>
        : <button type="button" onClick={() => setWrongName(true)} className="min-h-11 text-left text-sm font-semibold text-primary underline underline-offset-4">Is the name in our email wrong? Correct it</button>}
      <button type="submit" disabled={busy || said.password.length < 8} className={BUTTON}>{busy ? 'Saving…' : 'Save'}</button>
    </form>
  );
}
