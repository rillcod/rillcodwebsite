'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { MAIN_BUTTON, PLAIN_BUTTON } from './PeopleList';
import { Sheet } from './Sheet';
import { generateTempPassword } from '@/lib/utils/password';
import { loginText, whatsappShare } from '@/lib/people/login-share';

const FIELD = 'min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm font-normal text-foreground focus:border-primary focus:outline-none';
const LABEL = 'block space-y-1 text-sm font-semibold text-foreground';
const WARN = 'rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-3';
const ROLES: Array<[string, string]> = [['student', 'Learner'], ['parent', 'Parent'], ['teacher', 'Teacher'], ['school', 'School'], ['admin', 'Office']];

async function send(url: string, method: string, body: object, fallback: string) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || fallback);
  return json;
}
const words = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong. Please try again.');

function Ready({ name, email, password, phone }: { name: string; email: string; password: string; phone?: string | null }) {
  const text = loginText({ name, email, password }, window.location.origin);
  return (
    <>
      <p className="select-all whitespace-pre-wrap break-all rounded-xl border border-border bg-background p-3">{text}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={MAIN_BUTTON} onClick={() => void navigator.clipboard.writeText(text).then(() => toast.success('Login copied'), () => toast.error('Could not copy'))}>Copy login</button>
        <a href={whatsappShare(text, phone)} target="_blank" rel="noopener noreferrer" className={PLAIN_BUTTON}>Share on WhatsApp</a>
      </div>
    </>
  );
}

/** A login that was just made. Every People tab shows it here, once. */
export function NewLogin({ login, onClose }: { login: { name: string; email: string; password: string; phone?: string | null }; onClose: () => void }) {
  return (
    <Sheet above title="New login" note={login.name} onClose={onClose} foot={<button type="button" className={PLAIN_BUTTON} onClick={onClose}>Done</button>}>
      <p role="status" className="font-semibold">It works now. Share it before you close this.</p>
      <Ready {...login} />
    </Sheet>
  );
}

export type AccountOf = { id: string; name: string; email: string; accountPhone?: string; login?: 'on' | 'off' | 'none' | null; type: string };

/** Name, phone, and whether they may log in. */
export function EditAccount({ person, onClose, onSaved }: { person: AccountOf; onClose: () => void; onSaved: (change: { name: string; accountPhone: string; login: 'on' | 'off' }) => void }) {
  const [form, setForm] = useState({ name: person.name, phone: person.accountPhone ?? '', on: person.login !== 'off' });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  async function save() {
    setBusy(true); setProblem('');
    try {
      await send(`/api/portal-users/${person.id}`, 'PATCH', { full_name: form.name, phone: form.phone, is_active: form.on }, 'It could not be saved.');
      onSaved({ name: form.name, accountPhone: form.phone, login: form.on ? 'on' : 'off' });
      toast.success('Saved');
      onClose();
    } catch (error) { setProblem(words(error)); setBusy(false); }
  }
  return (
    <Sheet above title="Edit account" note={person.email} onClose={onClose} foot={<>
      <button type="button" className={PLAIN_BUTTON} disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className={MAIN_BUTTON} disabled={busy || !form.name.trim()} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
    </>}>
      <label className={LABEL}>Full name<input className={FIELD} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></label>
      <label className={LABEL}>{person.type === 'Student' ? 'Learner’s own phone (if any)' : 'Phone'}<input className={FIELD} inputMode="tel" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} /></label>
      <label className="flex min-h-11 items-center gap-3 font-semibold"><input type="checkbox" className="h-5 w-5 accent-primary" checked={form.on} onChange={(e) => setForm((f) => ({ ...f, on: e.target.checked }))} />Can log in</label>
      <p className="text-muted-foreground">They stay a {person.type.toLowerCase()}. This keeps their results and payments safe.</p>
      {problem && <p role="alert" className={WARN}>{problem}</p>}
    </Sheet>
  );
}

/** A password chosen here and handed over by the office. Nothing is sent. */
export function ChoosePassword({ person, onClose, onSaved }: { person: AccountOf; onClose: () => void; onSaved: (password: string) => void }) {
  const [password, setPassword] = useState(generateTempPassword);
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  async function save() {
    setBusy(true); setProblem('');
    try {
      const clean = password.trim();
      await send('/api/auth/reset-password', 'POST', { userId: person.id, newPassword: clean }, 'The password could not be changed.');
      setSaved(clean);
      onSaved(clean);
    } catch (error) { setProblem(words(error)); } finally { setBusy(false); }
  }
  return (
    <Sheet above title="Choose a password" note={person.name} onClose={onClose} foot={saved
      ? <button type="button" className={PLAIN_BUTTON} onClick={onClose}>Done</button>
      : <><button type="button" className={PLAIN_BUTTON} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={MAIN_BUTTON} disabled={busy || password.trim().length < 8} onClick={() => void save()}>{busy ? 'Saving…' : 'Save password'}</button></>}>
      {saved ? <><p role="status" className="font-semibold">The new password works now. Nothing was sent, so share it yourself.</p><Ready name={person.name} email={person.email} password={saved} phone={person.accountPhone} /></> : <>
        <label className={LABEL}>New password<input className={`${FIELD} font-mono`} autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <button type="button" className={PLAIN_BUTTON} onClick={() => setPassword(generateTempPassword())}>Make another</button>
        <p className="text-muted-foreground">{password.trim().length < 8 ? 'Use at least 8 letters or numbers.' : 'The old password stops working when you save.'}</p>
        {problem && <p role="alert" className={WARN}>{problem}</p>}
      </>}
    </Sheet>
  );
}

const EMAIL_LABEL: Record<string, string> = { parent: 'Parent’s own email', teacher: 'Teacher’s own email', school: 'School’s email', admin: 'Office person’s own email' };

type School = { id: string; name: string };
type Class = School & { school_id: string | null };

export function AddAccount({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [form, setForm] = useState({ name: '', email: '', password: generateTempPassword(), role: '', school: '', class: '' });
  const [schools, setSchools] = useState<School[] | null>(null);
  const [classes, setClasses] = useState<Class[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [made, setMade] = useState<{ name: string; email: string; password: string | null } | null>(null);
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));

  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        const [a, b] = await Promise.all(['/api/schools', '/api/classes'].map(async (url) => {
          const res = await fetch(url, { cache: 'no-store' });
          if (!res.ok) throw new Error('failed');
          return res.json();
        }));
        if (gone) return;
        setSchools(a.schools ?? a.data ?? []);
        setClasses(b.classes ?? b.data ?? []);
      } catch {
        if (!gone) { setSchools([]); setProblem('The schools and classes could not be loaded. Close this and try again.'); }
      }
    })();
    return () => { gone = true; };
  }, []);

  const missing = !form.name.trim() || (form.role !== 'student' && !form.email.trim()) || form.password.trim().length < 8 || !form.role || (form.role !== 'admin' && !form.school);
  async function save() {
    setBusy(true); setProblem('');
    try {
      const json = await send('/api/auth/signup', 'POST', {
        email: form.role === 'student' ? '' : form.email, password: form.password, fullName: form.name, role: form.role, school_id: form.school || null, class_id: form.class || null,
      }, 'The account could not be made.');
      setMade({ name: form.name.trim(), email: json.email || form.email.trim().toLowerCase(), password: json.temporary_password_issued === false ? null : form.password });
      onAdded();
    } catch (error) { setProblem(words(error)); } finally { setBusy(false); }
  }
  return (
    <Sheet above title="Add an account" onClose={onClose} foot={made
      ? <button type="button" className={PLAIN_BUTTON} onClick={onClose}>Done</button>
      : <><button type="button" className={PLAIN_BUTTON} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={MAIN_BUTTON} disabled={busy || missing} onClick={() => void save()}>{busy ? 'Making…' : 'Make the account'}</button></>}>
      {made ? <>
        <p role="status" className="font-semibold">{made.name} can log in now.</p>
        {made.password ? <Ready name={made.name} email={made.email} password={made.password} /> : <p>This email already had a login, so it was joined. Its password did not change.</p>}
      </> : <>
        <p className="text-muted-foreground">Many learners? <Link className="font-semibold text-primary underline" href="/dashboard/classes">Add them inside their class</Link>, or use the <Link className="font-semibold text-primary underline" href="/dashboard/students/bulk-register">long form</Link> to set boy or girl, email and password for each.</p>
        <label className={LABEL}>Who is it for?<select className={FIELD} value={form.role} onChange={(e) => set({ role: e.target.value, school: '', class: '' })}><option value="">Choose</option>{ROLES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className={LABEL}>Full name<input className={FIELD} value={form.name} onChange={(e) => set({ name: e.target.value })} /></label>
        {form.role === 'student'
          ? <p className="text-muted-foreground">We make the learner’s Rillcod login from their name.</p>
          : <label className={LABEL}>{EMAIL_LABEL[form.role] ?? 'Their own email'}<input type="email" className={FIELD} value={form.email} onChange={(e) => set({ email: e.target.value })} /><span className="font-normal text-muted-foreground">Use an email they open. Login details and messages go there.</span></label>}
        <label className={LABEL}>Password<input className={`${FIELD} font-mono`} autoComplete="off" value={form.password} onChange={(e) => set({ password: e.target.value })} /></label>
        <button type="button" className={PLAIN_BUTTON} onClick={() => set({ password: generateTempPassword() })}>Make another password</button>
        {form.role && form.role !== 'admin' && <label className={LABEL}>School<select className={FIELD} disabled={!schools} value={form.school} onChange={(e) => set({ school: e.target.value, class: '' })}><option value="">{schools ? 'Choose' : 'Loading…'}</option>{schools?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
        {form.role === 'student' && form.school && <label className={LABEL}>Class<select className={FIELD} value={form.class} onChange={(e) => set({ class: e.target.value })}><option value="">Choose for me</option>{classes.filter((c) => c.school_id === form.school).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
        {problem && <p role="alert" className={WARN}>{problem}</p>}
      </>}
    </Sheet>
  );
}
