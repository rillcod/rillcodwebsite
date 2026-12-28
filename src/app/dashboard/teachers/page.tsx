'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/auth-context';
import { createClient } from '@/lib/supabase/client';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { matchesPerson } from '@/lib/people/search';
import { PeopleTabs } from '@/components/people/PeopleTabs';
import { LOGIN_WORD, MAIN_BUTTON, PLAIN_BUTTON, PeopleTools } from '@/components/people/PeopleList';
import { ChoosePassword, NewLogin } from '@/components/people/AccountWindows';
import { ClassBoard } from '@/components/teachers/ClassBoard';
import { TeacherForm, type Teacher, type Room } from '@/components/people/TeacherForm';
import { TeacherSwapModal } from '@/components/teachers/TeacherSwapModal';
import { ClassListMaker } from '@/components/classes/ClassListMaker';

type School = { id: string; name: string };
const SPINNER = <div className="flex h-[60dvh] items-center justify-center"><div className="h-10 w-10 animate-spin rounded-full border-4 border-violet-500 border-t-transparent" /></div>;

export default function TeachersPage() {
  const { profile, loading } = useAuth();
  const router = useRouter();
  // A teacher's own home is the dashboard.
  useEffect(() => { if (!loading && profile?.role === 'teacher') router.replace('/dashboard'); }, [loading, profile?.role, router]);
  if (loading) return SPINNER;
  if (profile?.role === 'admin') return <Teachers />;
  if (profile?.role === 'teacher') return null;
  return <p className="p-8 text-center text-muted-foreground">You cannot open this page.</p>;
}

function Teachers() {
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [schools, setSchools] = useState<School[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [search, setSearch] = useState(useSearchParams().get('search') ?? '');
  const [kind, setKind] = useState('all');
  const [school, setSchool] = useState('all');
  const [openId, setOpenId] = useState('');
  const [busy, setBusy] = useState('');
  const [editing, setEditing] = useState<Teacher | 'new' | null>(null);
  const [password, setPassword] = useState<Teacher | null>(null);
  const [swap, setSwap] = useState<Teacher | null>(null);
  const [login, setLogin] = useState<{ name: string; email: string; password: string; phone?: string | null } | null>(null);
  const [view, setView] = useState<'teachers' | 'classes'>(useSearchParams().get('view') === 'classes' ? 'classes' : 'teachers');
  const [listOpen, setListOpen] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setErr('');
    try {
      const db = createClient();
      const [res, places, schoolRows, classRows] = await Promise.all([
        fetch('/api/portal-users?role=teacher', { cache: 'no-store' }),
        allRows(db.from('teacher_schools').select('id, teacher_id, school_id, schools(name)')),
        db.from('schools').select('id, name').order('name'),
        allRows(db.from('classes').select('id, name, school_id, teacher_id').eq('status', 'active')),
      ]);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'The teachers could not be loaded.');
      if (places.error || schoolRows.error || classRows.error) throw new Error('The schools could not be loaded. Please try again.');
      const list = (json.data ?? []) as Array<Omit<Teacher, 'places'>>;
      const phones = new Map<string, string | null>();
      for (let i = 0; i < list.length; i += 100) {
        const { data } = await db.from('portal_users').select('id, phone').in('id', list.slice(i, i + 100).map((t) => t.id));
        for (const row of data ?? []) phones.set(row.id, row.phone);
      }
      const byTeacher = new Map<string, Teacher['places']>();
      for (const row of (places.data ?? []) as Array<{ id: string; teacher_id: string | null; school_id: string | null; schools: { name: string } | null }>) {
        if (row.teacher_id && row.school_id) byTeacher.set(row.teacher_id, [...(byTeacher.get(row.teacher_id) ?? []), { id: row.id, school_id: row.school_id, name: row.schools?.name ?? 'School' }]);
      }
      setTeachers(list.map((t) => ({ ...t, full_name: t.full_name || t.email || 'Teacher', email: t.email || '', phone: phones.get(t.id) ?? t.phone ?? null, places: byTeacher.get(t.id) ?? [] })));
      setRooms(((classRows.data ?? []) as Room[]).sort((a, b) => a.name.localeCompare(b.name)));
      setSchools((schoolRows.data ?? []) as School[]);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'The teachers could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the server once, then sets what it said
  useEffect(() => { void load(); }, [load]);

  const is = (t: Teacher, wanted: string) => wanted === 'all' || (wanted === 'on' ? t.is_active : wanted === 'off' ? !t.is_active : t.places.length === 0);
  const shown = useMemo(() => teachers.filter((t) => is(t, kind)
    && (school === 'all' || t.school_id === school || t.places.some((p) => p.school_id === school))
    && (!search.trim() || matchesPerson([t.full_name, t.email, t.phone, ...t.places.map((p) => p.name)], search))), [teachers, kind, school, search]);

  async function change(t: Teacher, body: object, said: string, after: (t: Teacher) => Teacher | null) {
    setBusy(t.id);
    try {
      const res = await fetch(`/api/portal-users/${t.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'It could not be saved.');
      setTeachers((now) => now.flatMap((x) => (x.id === t.id ? after(x) ?? [] : x)));
      toast.success(said);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'It could not be saved.');
    } finally {
      setBusy('');
    }
  }
  const switchLogin = (t: Teacher) => change(t, { is_active: !t.is_active }, t.is_active ? `${t.full_name} can no longer log in.` : `${t.full_name} can log in again.`, (x) => ({ ...x, is_active: !t.is_active }));
  function makeOffice(t: Teacher) {
    if (confirm(`Make ${t.full_name} office staff?\n\nThey will see and change everything, in every school, and leave this list.`)) void change(t, { role: 'admin' }, `${t.full_name} is now office staff.`, () => null);
  }

  return (
    <div className="space-y-5 p-1 pb-10 mobile-page-root">
      <PeopleTabs />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Teachers</h1>
          <p className="text-sm text-muted-foreground">Tap a name to see everything and act on it.</p>
        </div>
        <button type="button" onClick={() => setEditing('new')} className={MAIN_BUTTON}>Add a teacher</button>
      </div>
      <div role="group" aria-label="Show" className="inline-flex rounded-2xl border border-border bg-card p-1">
        {([['teachers', 'Teachers'], ['classes', 'Who teaches each class']] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)} className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${view === key ? 'bg-primary text-primary-foreground' : 'text-foreground'}`}>{label}</button>)}
      </div>

      <PeopleTools
        search={search} onSearch={setSearch} hint={view === 'classes' ? 'Class, school or teacher' : 'Name, phone, email or school'}
        kinds={{ on: teachers.filter((t) => is(t, 'on')).length, off: teachers.filter((t) => is(t, 'off')).length, none: teachers.filter((t) => is(t, 'none')).length }}
        labels={{ on: LOGIN_WORD.on, off: LOGIN_WORD.off, none: 'No school yet' }} kind={kind} total={teachers.length} onKind={(value) => setKind(kind === value ? 'all' : value)}
        filters={[{ key: 'school', label: 'School', value: school, choices: schools.map((s) => ({ value: s.id, label: s.name })), onChange: setSchool }]}
        onClear={() => { setSearch(''); setKind('all'); setSchool('all'); }} onPrint={() => setListOpen(true)} printing="Print a list" count={shown.length} onRefresh={() => void load()} busy={loading}
      />
      {err && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-foreground"><span>{err}</span><button type="button" onClick={() => void load()} className={PLAIN_BUTTON}>Try again</button></div>}

      {view === 'classes' && !loading && !err && <ClassBoard teachers={teachers} search={search} school={school} onChanged={() => void load(true)} />}
      {view === 'teachers' && <section aria-label="Teachers" className="overflow-hidden rounded-2xl border border-border bg-card">
        <p className="border-b border-border bg-muted/40 px-3 py-3 text-right text-sm text-muted-foreground sm:px-4">{shown.length} of {teachers.length}</p>
        {!shown.length ? <p className="px-4 py-12 text-center text-sm text-muted-foreground">{loading ? 'Loading…' : err ? 'The list could not be loaded.' : teachers.length ? 'Nobody matches. Try fewer letters, or clear the filters.' : 'No teachers yet. Use Add a teacher.'}</p> : (
          <ul className="divide-y divide-border">
            {shown.map((t) => {
              const open = openId === t.id;
              const search = encodeURIComponent(t.email || t.full_name);
              return (
                <li key={t.id} className="px-3 py-2.5 sm:px-4">
                  <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? '' : t.id)} className="min-h-11 w-full text-left">
                    <span className="block break-words font-bold text-foreground">{t.full_name}</span>
                    <span className="block break-words text-sm text-muted-foreground">{t.phone || t.email}</span>
                    <span className={`block break-words text-sm ${t.places.length ? 'text-foreground' : 'text-amber-900 dark:text-amber-300'}`}>{t.places.length ? t.places.map((p) => p.name).join(', ') : 'No school yet'}</span>
                    {!t.is_active && <span className="block text-sm text-rose-800 dark:text-rose-300">{LOGIN_WORD.off}</span>}
                  </button>
                  {open && (
                    <div className="mt-3 space-y-3 rounded-xl border border-border bg-background p-3 text-sm sm:p-4">
                      <p className="break-all text-foreground">{t.email}</p>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => setEditing(t)} className={t.places.length ? PLAIN_BUTTON : MAIN_BUTTON}>{t.places.length ? 'Edit, schools and classes' : 'Choose schools and classes'}</button>
                        <button type="button" onClick={() => setPassword(t)} className={PLAIN_BUTTON}>New password</button>
                        <button type="button" disabled={busy === t.id} onClick={() => void switchLogin(t)} className={PLAIN_BUTTON}>{t.is_active ? 'Switch off' : 'Switch on'}</button>
                        <Link href={`/dashboard/card-studio?mode=issuance&type=teacher&q=${encodeURIComponent(t.full_name || t.email)}`} className={PLAIN_BUTTON}>Card</Link>
                        <Link href={`/dashboard/records?type=Teacher&q=${search}`} className={PLAIN_BUTTON}>Account</Link>
                        <button type="button" disabled={busy === t.id} onClick={() => makeOffice(t)} className={PLAIN_BUTTON}>Make office staff</button>
                        <button type="button" onClick={() => setSwap(t)} className={`${PLAIN_BUTTON} text-rose-800 dark:text-rose-300`}>Hand over classes or remove</button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>}

      {listOpen && <ClassListMaker session="" onClose={() => setListOpen(false)} start={{ title: 'Teachers', columns: ['name', 'contact', 'login', 'school'], sort: 'screen', group: 'none' }}
        people={shown.map((t) => ({ id: t.id, full_name: t.full_name, rc: null, email: t.email, contact: t.phone || null, school_name: t.places.map((p) => p.name).join(', ') || null, status: t.is_active ? LOGIN_WORD.on : LOGIN_WORD.off }))} />}
      {editing && <TeacherForm key={editing === 'new' ? 'new' : editing.id} teacher={editing === 'new' ? null : editing} schools={schools} rooms={rooms} teachers={teachers} onClose={() => setEditing(null)} onSaved={(done) => {
        setEditing(null);
        if (done.login) setLogin(done.login);
        if (done.problem) toast.error(`${done.name} was saved, but: ${done.problem}`, { duration: 12_000 }); else toast.success(`${done.name} saved.`);
        void load();
      }} />}
      {password && <ChoosePassword person={{ id: password.id, name: password.full_name, email: password.email, accountPhone: password.phone ?? '', type: 'Teacher' }} onClose={() => setPassword(null)} onSaved={() => {}} />}
      {login && <NewLogin login={login} onClose={() => setLogin(null)} />}
      {swap && (
        <TeacherSwapModal
          teacher={{ id: swap.id, full_name: swap.full_name, email: swap.email, is_active: swap.is_active }} assignedSchoolNames={swap.places.map((p) => p.name)}
          otherTeachers={teachers.filter((t) => t.id !== swap.id && t.is_active !== false).map((t) => ({ id: t.id, full_name: t.full_name, email: t.email, is_active: t.is_active }))}
          onClose={() => setSwap(null)}
          onComplete={(result) => {
            setSwap(null);
            if (result.credentials) setLogin({ name: result.credentials.name, email: result.credentials.email, password: result.credentials.tempPassword, phone: result.credentials.phone });
            const classes = `${result.classesMoved} class${result.classesMoved === 1 ? '' : 'es'}`;
            const gone = result.outgoingAction === 'remove' ? ' The old account was removed.' : result.outgoingAction === 'deactivate' ? ' The old login was switched off.' : '';
            toast.success(`${result.exchanged ? `Classes exchanged with ${result.replacementName}: ${classes}.` : result.replacementName ? `${classes} handed to ${result.replacementName}.` : `${classes} left without a teacher.`}${gone}`);
            void load();
          }}
        />
      )}
    </div>
  );
}
