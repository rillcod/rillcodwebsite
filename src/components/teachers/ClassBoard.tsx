'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PLAIN_BUTTON } from '@/components/people/PeopleList';
import type { Teacher } from '@/components/people/TeacherForm';
import { matchesPerson } from '@/lib/people/search';
import { worksIn } from '@/lib/teachers/who-takes';
import { shortClass } from '@/lib/timetable/class-times';

type Row = { id: string; name: string; status: string | null; school_id: string | null; teacher_id: string | null; confirmed_students?: number; unconfirmed_students?: number; /** Learners whose own grade is not one this class is for. */ other_grades?: Record<string, number> | null; schools?: { name: string } | null };
type Plan = { fills: Array<{ from: string; to: string; grade: string; count: number }>; splits: Array<{ key: string; school_id: string; teacher_id: string; grade: string; from: string[]; count: number }> };
const here = (r: Row) => r.confirmed_students ?? 0, unchecked = (r: Row) => r.unconfirmed_students ?? 0;
/** Only learners put in for this term are called here. The rest of last session's list is said apart. */
const counted = (inNow: number, waiting: number) => [`${inNow} here`, waiting > 0 && `${waiting} not checked yet`].filter(Boolean).join(', ');
/** Children are listed, but nobody has said yet which of them came back this year. */
const unsaid = (r: Row) => here(r) === 0 && unchecked(r) > 0;
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** Who teaches which class, school by school. Choosing another name saves at once and can be undone. */
export function ClassBoard({ teachers, search, school, onChanged }: { teachers: Teacher[]; search: string; school: string; onChanged: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [who, setWho] = useState('');
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [plan, setPlan] = useState<Plan>({ fills: [], splits: [] });
  const [said, setSaid] = useState('');
  const [undo, setUndo] = useState<{ says: string; id: string; back: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [res, next] = await Promise.all([fetch('/api/classes', { cache: 'no-store' }), fetch('/api/classes/settle', { cache: 'no-store' }).catch(() => null)]);
      const ready = next?.ok ? await next.json().catch(() => null) : null;
      setPlan({ fills: ready?.fills ?? [], splits: ready?.splits ?? [] });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'The classes could not be opened. Please try again.');
      setRows(((json.data ?? []) as Row[]).filter((r) => r.status === 'active'));
    } catch (cause) { setProblem((cause as Error).message); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the classes when the board opens
  useEffect(() => { void load(); }, [load]);

  const name = useMemo(() => new Map(teachers.map((t) => [t.id, t.full_name])), [teachers]);
  const active = teachers.filter((t) => t.is_active);
  const all = rows ?? [];
  const lost = (r: Row) => !active.some((t) => t.id === r.teacher_id);
  const load1 = active.map((t) => { const mine = all.filter((r) => r.teacher_id === t.id); return { t, classes: mine.length, learners: mine.reduce((n, r) => n + here(r), 0), waiting: mine.reduce((n, r) => n + unchecked(r), 0) }; }).sort((a, b) => b.learners + b.waiting - a.learners - a.waiting);
  const most = Math.max(1, ...load1.map((l) => l.learners + l.waiting));
  const shown = all.filter((r) => (school === 'all' || r.school_id === school) && (!who || (who === 'lost' ? lost(r) : who === 'wrong' ? !!r.other_grades : who === 'unsaid' ? unsaid(r) : r.teacher_id === who))
    && (!search.trim() || matchesPerson([r.name, r.schools?.name, name.get(r.teacher_id ?? '')], search)));
  const places = [...new Map(shown.map((r) => [r.school_id ?? '', r.schools?.name ?? 'No school'])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const wrong = all.filter((r) => r.other_grades).length;
  const without = all.filter(lost).length;
  const quiet = all.filter(unsaid).length;
  const label = (id: string) => shortClass(all.find((r) => r.id === id)?.name ?? 'another class');

  const give = async (row: Row, to: string, undoing = false) => {
    const from = row.teacher_id;
    setBusy(row.id); setProblem(''); setUndo(null);
    try {
      const res = await fetch('/api/teacher-schools', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ classes: [{ id: row.id, teacher_id: to }] }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'It was not changed. Please try again.');
      setRows((now) => (now ?? []).map((r) => (r.id === row.id ? { ...r, teacher_id: to } : r)));
      if (!undoing && from && active.some((t) => t.id === from)) setUndo({ says: `${name.get(to)} now teaches ${shortClass(row.name)}, ${row.schools?.name ?? ''}.`, id: row.id, back: from });
      onChanged();
    } catch (cause) { setProblem((cause as Error).message); } finally { setBusy(''); }
  };

  const settle = async (what: { from: string } | { split: string }, id: string) => {
    setBusy(id); setProblem(''); setUndo(null); setSaid('');
    try {
      const res = await fetch('/api/classes/settle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(what) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'They were not moved. Please try again.');
      setSaid(`${many(json.moved, 'child', 'children')} moved${json.class ? ` to the new class, ${shortClass(json.class.name)}` : ''}.${json.failed ? ` ${json.failed} could not be moved and stayed where they were.` : ''}`);
      await load(); onChanged();
    } catch (cause) { setProblem((cause as Error).message); } finally { setBusy(''); }
  };

  if (!rows) return <p role={problem ? 'alert' : 'status'} className="rounded-2xl border border-border bg-card p-6 text-center text-foreground">{problem || 'Opening the classes…'}{problem && <button type="button" className={`${PLAIN_BUTTON} ml-3`} onClick={() => { setProblem(''); void load(); }}>Try again</button>}</p>;
  return (
    <div className="space-y-4">
      <section aria-label="Work of each teacher" className="rounded-2xl border border-border bg-card p-3 sm:p-4">
        <h2 className="font-bold text-foreground">How the work is shared</h2>
        <ul className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
          {load1.map(({ t, classes, learners, waiting }) => (
            <li key={t.id}><button type="button" aria-pressed={who === t.id} onClick={() => setWho(who === t.id ? '' : t.id)} className={`w-full rounded-xl border px-3 py-2 text-left ${who === t.id ? 'border-primary bg-primary/5' : 'border-transparent hover:bg-muted'}`}>
              <span className="flex items-baseline justify-between gap-3"><span className="min-w-0 break-words font-semibold text-foreground">{t.full_name}</span><span className="shrink-0 text-sm text-muted-foreground">{many(classes, 'class', 'classes')}</span></span>
              <span className="block text-sm text-muted-foreground">{counted(learners, waiting)}</span>
              <span aria-hidden className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full bg-[#3987E5]" style={{ width: `${(learners / most) * 100}%` }} /><span className="block h-full bg-[#3987E5]/35" style={{ width: `${(waiting / most) * 100}%` }} /></span>
            </button></li>
          ))}
        </ul>
        {wrong > 0 && <button type="button" onClick={() => setWho('wrong')} className={`${PLAIN_BUTTON} mt-3 mr-2`}>{many(wrong, 'class has', 'classes have')} children of another grade</button>}
        {quiet > 0 && <button type="button" onClick={() => setWho('unsaid')} className={`${PLAIN_BUTTON} mt-3 mr-2`}>{many(quiet, 'class is', 'classes are')} waiting for the teacher to say who came back</button>}
        {without > 0 && <button type="button" onClick={() => setWho('lost')} className={`${PLAIN_BUTTON} mt-3`}>{many(without, 'class has', 'classes have')} no working teacher</button>}
        {who && <button type="button" onClick={() => setWho('')} className="mt-2 min-h-11 text-sm font-semibold text-primary">Show every class</button>}
      </section>
      {plan.splits.length > 0 && <section aria-label="Grades ready for their own class" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 sm:p-4">
        <h2 className="font-bold text-foreground">Big enough for their own class</h2>
        <ul className="mt-2 divide-y divide-amber-500/30">{plan.splits.map((s) => (
          <li key={s.key} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="min-w-0 text-sm text-foreground"><b>{all.find((r) => r.school_id === s.school_id)?.schools?.name}</b>: {many(s.count, 'child', 'children')} in {s.grade}, now sharing {s.from.map(label).join(' and ')} with other grades. {name.get(s.teacher_id) ?? 'The same teacher'} keeps them.</span>
            <button type="button" disabled={!!busy} onClick={() => void settle({ split: s.key }, s.key)} className="min-h-11 shrink-0 rounded-xl bg-primary px-4 text-sm font-bold text-white disabled:opacity-60">{busy === s.key ? 'Moving them…' : `Make a ${s.grade} class`}</button>
          </li>))}</ul>
      </section>}
      {said && <p role="status" className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 font-semibold text-foreground">{said}</p>}
      {problem && <p role="alert" className="rounded-2xl border border-border bg-card p-4 font-semibold text-foreground">{problem}</p>}
      {undo && <p role="status" className="sticky top-2 z-10 flex items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-2 font-semibold text-foreground shadow"><span>{undo.says}</span><button type="button" className={PLAIN_BUTTON} onClick={() => { const row = all.find((r) => r.id === undo.id); if (row) void give(row, undo.back, true); }}>Undo</button></p>}
      {!places.length && <p className="rounded-2xl border border-border bg-card p-6 text-center text-foreground">No class matches that.</p>}
      {places.map(([id, place]) => (
        <section key={id} aria-label={place} className="rounded-2xl border border-border bg-card">
          <h2 className="border-b border-border px-3 py-3 font-bold text-foreground sm:px-4">{place}</h2>
          <ul className="divide-y divide-border">
            {shown.filter((r) => (r.school_id ?? '') === id).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })).map((r) => {
              const goes = plan.fills.filter((f) => f.from === r.id);
              const near = active.filter((t) => worksIn(t, id)), others = active.filter((t) => !worksIn(t, id));
              return (
                <li key={r.id} className="grid gap-2 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_16rem] sm:items-center sm:px-4">
                  <span className="min-w-0"><Link href={`/dashboard/classes/${r.id}`} className="break-words font-semibold text-primary">{shortClass(r.name)}</Link><span className="block text-sm text-muted-foreground">{here(r) + unchecked(r) ? counted(here(r), unchecked(r)) : 'No learners this term'}</span>
                    {goes.length > 0 && <span className="mt-1 block text-sm text-foreground">Tonight {goes.map((f) => `${f.count} in ${f.grade} move to ${label(f.to)}`).join(', ')}. <button type="button" disabled={!!busy} onClick={() => void settle({ from: r.id }, r.id)} className="min-h-11 font-semibold text-primary underline">{busy === r.id ? 'Moving them…' : 'Move them now'}</button></span>}
                    {r.other_grades && !goes.length && !plan.splits.some((s) => s.from.includes(r.id)) && <span className="mt-1 block text-sm font-semibold text-amber-900 dark:text-amber-300">{Object.entries(r.other_grades).sort(([a], [b]) => a.localeCompare(b)).map(([grade, n]) => `${n} in ${grade}`).join(', ')}, but this class is not for them. <Link href={`/dashboard/classes/transfer?from=${r.id}`} className="text-primary underline">Move them</Link></span>}</span>
                  <select aria-label={`Main teacher of ${shortClass(r.name)}, ${place}`} value={lost(r) ? '' : r.teacher_id!} disabled={!!busy} onChange={(e) => void give(r, e.target.value)} className={`min-h-11 w-full rounded-xl border bg-background px-3 text-base text-foreground sm:text-sm ${lost(r) ? 'border-amber-500' : 'border-border'}`}>
                    {lost(r) && <option value="" disabled>Choose a teacher</option>}
                    {near.length > 0 && <optgroup label="In this school">{near.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}</optgroup>}
                    {others.length > 0 && <optgroup label="Add to this school">{others.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}</optgroup>}
                  </select>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
