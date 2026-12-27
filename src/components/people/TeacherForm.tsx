'use client';

import { useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from './PeopleList';
import { Sheet } from './Sheet';
import { generateTempPassword } from '@/lib/utils/password';
import { matchesPerson } from '@/lib/people/search';

export type Teacher = { id: string; full_name: string; email: string; phone: string | null; is_active: boolean; school_id: string | null; places: Array<{ id: string; school_id: string; name: string }> };
type School = { id: string; name: string };

const FIELD = 'min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm font-normal text-foreground focus:border-primary focus:outline-none';
const LABEL = 'block space-y-1 text-sm font-semibold text-foreground';
const SUBJECTS = ['Coding & Python', 'Robotics & IoT', 'Scratch & Web', 'Full STEM'];

async function send(url: string, method: string, body: object, fallback: string) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || fallback);
  return json;
}

/** Add a teacher, or change one, and choose their schools. */
export function TeacherForm({ teacher, schools, onClose, onSaved }: {
  teacher: Teacher | null; schools: School[]; onClose: () => void;
  /** `login` is there when an account was made; `problem` when the schools were not all saved. */
  onSaved: (done: { name: string; login?: { name: string; email: string; password: string; phone?: string | null }; problem?: string }) => void;
}) {
  const [form, setForm] = useState({ name: teacher?.full_name ?? '', email: teacher?.email ?? '', phone: teacher?.phone ?? '', subject: '', password: teacher ? '' : generateTempPassword() });
  const [chosen, setChosen] = useState<string[]>(teacher?.places.map((p) => p.school_id) ?? []);
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  const name = form.name.trim(), email = form.email.trim(), phone = form.phone.trim(), subject = form.subject.trim();
  const ready = name && email && (teacher || (chosen.length > 0 && form.password.trim().length >= 8));

  async function save() {
    setBusy(true); setProblem('');
    try {
      const bio = subject ? { bio: `Subject: ${subject}` } : {};
      let id = teacher?.id ?? '';
      // Editing never touches whether they can log in; that has its own button.
      if (teacher) await send(`/api/portal-users/${id}`, 'PATCH', { full_name: name, email, phone: phone || null, ...bio }, 'The teacher could not be saved.');
      else id = (await send('/api/auth/signup', 'POST', { email, password: form.password.trim(), fullName: name, role: 'teacher', school_id: chosen[0], ...(phone ? { phone } : {}), ...bio }, 'The teacher could not be added.')).user_id;

      const before = teacher?.places ?? [];
      const moves = await Promise.allSettled([
        ...before.filter((p) => !chosen.includes(p.school_id)).map((p) => send('/api/teacher-schools', 'DELETE', { id: p.id }, `${p.name} could not be taken off.`)),
        ...chosen.filter((school) => !before.some((p) => p.school_id === school)).map((school) => send('/api/teacher-schools', 'POST', { teacher_id: id, school_id: school }, `${schools.find((s) => s.id === school)?.name ?? 'A school'} could not be added.`)),
      ]);
      const missed = moves.flatMap((m) => (m.status === 'rejected' ? [m.reason instanceof Error ? m.reason.message : 'A school could not be saved.'] : []));
      onSaved({ name, ...(teacher ? {} : { login: { name, email: email.toLowerCase(), password: form.password.trim(), phone: phone || null } }), ...(missed.length ? { problem: missed.join(' ') } : {}) });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'It could not be saved. Please try again.');
      setBusy(false);
    }
  }

  return (
    <Sheet above title={teacher ? 'Edit teacher' : 'Add a teacher'} note={teacher?.email} onClose={onClose} foot={<>
      <button type="button" className={PLAIN_BUTTON} disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className={MAIN_BUTTON} disabled={busy || !ready} onClick={() => void save()}>{busy ? 'Saving…' : teacher ? 'Save' : 'Add teacher'}</button>
    </>}>
      <label className={LABEL}>Full name<input className={FIELD} value={form.name} onChange={(e) => set({ name: e.target.value })} /></label>
      <label className={LABEL}>Teacher’s own email<input type="email" className={FIELD} value={form.email} onChange={(e) => set({ email: e.target.value })} /></label>
      <label className={LABEL}>Phone<input inputMode="tel" className={FIELD} value={form.phone} onChange={(e) => set({ phone: e.target.value })} /></label>
      <label className={LABEL}>What they teach{teacher ? ' (leave empty to keep what is saved)' : ' (if you know)'}<input list="teacher-subjects" className={FIELD} value={form.subject} onChange={(e) => set({ subject: e.target.value })} /></label>
      <datalist id="teacher-subjects">{SUBJECTS.map((s) => <option key={s} value={s} />)}</datalist>
      {!teacher && <>
        <label className={LABEL}>Password<input autoComplete="off" className={`${FIELD} font-mono`} value={form.password} onChange={(e) => set({ password: e.target.value })} /></label>
        <button type="button" className={PLAIN_BUTTON} onClick={() => set({ password: generateTempPassword() })}>Make another password</button>
      </>}
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-foreground">Schools they teach in ({chosen.length})</legend>
        {schools.length > 5 && <input type="search" aria-label="Find a school" placeholder="Find a school" className={FIELD} value={find} onChange={(e) => setFind(e.target.value)} />}
        {!schools.length && <p className="text-muted-foreground">No schools yet. Add a school first.</p>}
        <div className="max-h-56 divide-y divide-border overflow-y-auto rounded-xl border border-border">
          {schools.filter((s) => !find.trim() || matchesPerson([s.name], find)).map((s) => (
            <label key={s.id} className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={chosen.includes(s.id)} onChange={(e) => setChosen((now) => (e.target.checked ? [...now, s.id] : now.filter((x) => x !== s.id)))} />{s.name}
            </label>
          ))}
        </div>
      </fieldset>
      {problem && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-3">{problem}</p>}
    </Sheet>
  );
}
