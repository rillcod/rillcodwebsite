'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { sendLearnerDetails } from '@/components/people/LearnerDetails';
import { ChevronDownIcon } from '@/lib/icons';

const BUTTON = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-3 text-sm font-bold text-foreground disabled:opacity-50';
type Known = { gender: string | null; date_of_birth: string | null };

/** The class teacher knows most answers already: one tap for boy or girl, and a birthday when they have it. */
export function ClassMissingDetails({ students }: { students: Array<{ id: string; full_name: string }> }) {
  const [known, setKnown] = useState<Record<string, Known> | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const ids = useMemo(() => students.map((s) => s.id).sort().join(','), [students]);

  useEffect(() => {
    if (!ids) return;
    let left = false;
    fetch('/api/people/list-details', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: ids.split(',') }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!left && j) setKnown(Object.fromEntries(j.people.map((p: Known & { id: string }) => [p.id, { gender: p.gender, date_of_birth: /-01-01$/.test(p.date_of_birth ?? '') ? null : p.date_of_birth }]))); })
      .catch(() => { /* the class still works without it */ });
    return () => { left = true; };
  }, [ids]);

  const missing = students.filter((s) => known?.[s.id] && (!known[s.id].gender || !known[s.id].date_of_birth));
  if (!missing.length) return null;

  async function save(id: string, said: Partial<{ gender: string; date_of_birth: string }>) {
    setBusy(id);
    try {
      await sendLearnerDetails(id, said);
      setKnown((all) => (all ? { ...all, [id]: { ...all[id], ...said } } : all));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'It did not save. Please try again.');
    } finally {
      setBusy('');
    }
  }

  return (
    <section aria-label="Learner details" className="rounded-2xl border border-border bg-card px-3 py-2 sm:px-4">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-h-11 w-full items-center justify-between gap-3 text-left">
        <span className="min-w-0">
          <span className="block text-sm font-bold text-foreground">Gender and birthdays</span>
          <span className="block text-xs text-muted-foreground">{missing.length} {missing.length === 1 ? 'learner has' : 'learners have'} something missing</span>
        </span>
        <ChevronDownIcon className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul className="mt-2 divide-y divide-border">
          {missing.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <p className="min-w-0 flex-1 basis-40 text-sm font-semibold text-foreground">{s.full_name}</p>
              <div className="flex flex-wrap items-center gap-2">
                {!known![s.id].gender && (['male', 'female'] as const).map((g) => <button key={g} type="button" aria-label={`${s.full_name} is a ${g === 'male' ? 'boy' : 'girl'}`} disabled={busy === s.id} className={BUTTON} onClick={() => void save(s.id, { gender: g })}>{g === 'male' ? 'Boy' : 'Girl'}</button>)}
                {!known![s.id].date_of_birth && (
                  <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const day = String(new FormData(e.currentTarget).get('day') ?? ''); if (day) void save(s.id, { date_of_birth: day }); }}>
                    <input type="date" name="day" aria-label={`Birthday of ${s.full_name}`} className="min-h-11 rounded-xl border border-border bg-background px-2 text-base text-foreground sm:text-sm" />
                    <button type="submit" disabled={busy === s.id} className={BUTTON}>Save</button>
                  </form>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
