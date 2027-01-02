'use client';

import { useEffect, useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from './PeopleList';
import { Sheet } from './Sheet';
import { generateTempPassword } from '@/lib/utils/password';
import { shortClass } from '@/lib/timetable/class-times';
import { whoTakes, worksIn } from '@/lib/teachers/who-takes';
import { matchesPerson } from '@/lib/people/search';
import type { Check } from '@/lib/teachers/checks';
import { TeacherChecks } from './TeacherChecks';

export type Teacher = { id: string; full_name: string; email: string; phone: string | null; is_active: boolean; school_id: string | null; places: Array<{ id: string; school_id: string; name: string }> };
type School = { id: string; name: string };
export type Room = { id: string; name: string; school_id: string | null; teacher_id: string | null };

const FIELD = 'min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm font-normal text-foreground focus:border-primary focus:outline-none';
const LABEL = 'block space-y-1 text-sm font-semibold text-foreground';
const ME = 'me';
const SUBJECTS = ['Coding & Python', 'Robotics & IoT', 'Scratch & Web', 'Full STEM'];

async function send(url: string, method: string, body: object, fallback: string) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || fallback);
  return json;
}

/** Add a teacher, or change one, and choose their schools. */
export function TeacherForm({ teacher, schools, rooms, teachers, onClose, onSaved }: {
  teacher: Teacher | null; schools: School[]; /** Classes that are running, and everybody who can take one. */ rooms: Room[]; teachers: Teacher[]; onClose: () => void;
  /** `login` is there when an account was made; `problem` when the schools were not all saved. */
  onSaved: (done: { name: string; login?: { name: string; email: string; password: string; phone?: string | null }; problem?: string }) => void;
}) {
  const [form, setForm] = useState({ name: teacher?.full_name ?? '', email: teacher?.email ?? '', phone: teacher?.phone ?? '', subject: '', password: teacher ? '' : generateTempPassword() });
  const [chosen, setChosen] = useState<string[]>(teacher?.places.map((p) => p.school_id) ?? []);
  const [find, setFind] = useState('');
  /** Who the main teacher of a class will be, where it changes. ME is the teacher on this form. */
  const [owner, setOwner] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  /** Null until they are read, so a list that did not load can never be saved over the real one. */
  const [checks, setChecks] = useState<Check[] | null>(teacher ? null : []);
  const [checksSaid, setChecksSaid] = useState('');
  const teacherId = teacher?.id;
  useEffect(() => {
    if (!teacherId) return;
    let on = true;
    void fetch(`/api/teacher-checks?teacher=${teacherId}`, { cache: 'no-store' }).then(async (r) => {
      const json = await r.json().catch(() => ({}));
      if (!on) return;
      if (r.ok) setChecks((json.data ?? []).map((c: Check) => ({ ...c, note: c.note ?? '' }))); else setChecksSaid(r.status === 403 ? '' : json.error || 'The safety checks did not load.');
    }).catch(() => { if (on) setChecksSaid('The safety checks did not load.'); });
    return () => { on = false; };
  }, [teacherId]);
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  const name = form.name.trim(), email = form.email.trim(), phone = form.phone.trim(), subject = form.subject.trim();
  const me = teacher?.id ?? ME;
  // The system chooses first: a class left behind goes to a teacher already in that school, and a class whose teacher is gone comes to this one.
  const ownerOf = (room: Room) => {
    const on = !!room.school_id && chosen.includes(room.school_id), picked = owner[room.id];
    if (picked && (on || picked !== me)) return picked;
    if (!on && room.teacher_id === me) return whoTakes(room, me, teachers, rooms) ?? me;
    if (on && !teachers.some((t) => t.id === room.teacher_id && t.is_active)) return me;
    return room.teacher_id ?? '';
  };
  // The classes of every school ticked, and of any school just unticked where this teacher still has one.
  const places = schools.map((s) => ({ ...s, on: chosen.includes(s.id), rooms: rooms.filter((r) => r.school_id === s.id && (chosen.includes(s.id) || r.teacher_id === me)) })).filter((s) => s.rooms.length);
  const left = places.flatMap((s) => (s.on ? [] : s.rooms.filter((r) => ownerOf(r) === me)));
  const ready = !left.length && name && email && (teacher || (chosen.length > 0 && form.password.trim().length >= 8));

  async function save() {
    setBusy(true); setProblem('');
    try {
      const bio = subject ? { bio: `Subject: ${subject}` } : {};
      let id = teacher?.id ?? '';
      // Editing never touches whether they can log in; that has its own button.
      if (teacher) await send(`/api/portal-users/${id}`, 'PATCH', { full_name: name, email, phone: phone || null, ...bio }, 'The teacher could not be saved.');
      else id = (await send('/api/auth/signup', 'POST', { email, password: form.password.trim(), fullName: name, role: 'teacher', school_id: chosen[0], ...(phone ? { phone } : {}), ...bio }, 'The teacher could not be added.')).user_id;

      // First the new schools, then who teaches each class, and only then the schools they leave.
      const before = teacher?.places ?? [];
      const moves = await Promise.allSettled(chosen.filter((school) => !before.some((p) => p.school_id === school)).map((school) => send('/api/teacher-schools', 'POST', { teacher_id: id, school_id: school }, `${schools.find((s) => s.id === school)?.name ?? 'A school'} could not be added.`)));
      const given = places.flatMap((s) => s.rooms).filter((r) => ownerOf(r) && ownerOf(r) !== r.teacher_id).map((r) => ({ id: r.id, teacher_id: ownerOf(r) === ME ? id : ownerOf(r) }));
      if (given.length) moves.push(...await Promise.allSettled([send('/api/teacher-schools', 'PATCH', { classes: given }, 'The classes were not changed.')]));
      moves.push(...await Promise.allSettled(before.filter((p) => !chosen.includes(p.school_id)).map((p) => send('/api/teacher-schools', 'DELETE', { id: p.id }, `${p.name} could not be taken off.`))));
      if (checks && (teacher || checks.length)) moves.push(...await Promise.allSettled([send('/api/teacher-checks', 'PUT', { teacher: id, checks }, 'The safety checks were not saved.')]));
      const missed = moves.flatMap((m) => (m.status === 'rejected' ? [m.reason instanceof Error ? m.reason.message : 'A school could not be saved.'] : []));
      onSaved({ name, ...(teacher ? {} : { login: { name, email: email.toLowerCase(), password: form.password.trim(), phone: phone || null } }), ...(missed.length ? { problem: missed.join(' ') } : {}) });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'It could not be saved. Please try again.');
      setBusy(false);
    }
  }

  return (
    <Sheet above title={teacher ? 'Edit teacher' : 'Add a teacher'} note={teacher?.email} onClose={onClose} foot={<>
      {left.length > 0 && <p className="w-full text-sm font-semibold text-amber-900 dark:text-amber-300">Choose who takes {left.map((r) => shortClass(r.name)).join(', ')} first.</p>}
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
      {places.length > 0 && <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-foreground">Main teacher of each class</legend>
        {places.map((s) => <div key={s.id} className={`space-y-2 rounded-xl border p-3 ${s.rooms.some((r) => left.includes(r)) ? 'border-amber-500' : 'border-border'}`}>
          <p className="font-semibold text-foreground">{s.name}</p>
          {!s.on && <p className="text-amber-900 dark:text-amber-300">{left.some((r) => s.rooms.includes(r)) ? `${name || 'This teacher'} is leaving this school. Choose who takes the class.` : 'These classes go to a teacher who is already in this school. You can choose another one.'}</p>}
          {s.rooms.map((r) => { const able = teachers.filter((t) => t.id !== teacher?.id && t.is_active && (t.id === r.teacher_id || worksIn(t, s.id))); const others = able.length || s.on ? able : teachers.filter((t) => t.id !== teacher?.id && t.is_active); return (
            <label key={r.id} className="grid gap-1 text-sm sm:grid-cols-2 sm:items-center sm:gap-3"><span className="min-w-0 break-words text-foreground">{shortClass(r.name)}</span>
              <select className={FIELD} value={!s.on && ownerOf(r) === me ? '' : ownerOf(r)} onChange={(e) => setOwner((now) => ({ ...now, [r.id]: e.target.value }))}>
                {(!s.on || !ownerOf(r)) && <option value="" disabled>Choose a teacher</option>}
                {s.on && <option value={me}>{name || 'This teacher'}</option>}
                {others.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
              </select>
            </label>
          ); })}
        </div>)}
      </fieldset>}
      {checks ? <TeacherChecks value={checks} onChange={setChecks} field={FIELD} /> : checksSaid ? <p className="text-sm text-muted-foreground">{checksSaid} Everything else can be saved.</p> : null}
      {problem && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-3">{problem}</p>}
    </Sheet>
  );
}
