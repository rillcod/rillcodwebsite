'use client';

import { useState } from 'react';
import { GradeSelect } from '@/components/classes/GradeSelect';

type Learner = { id: string; full_name?: string | null; grade?: string | null };

/** Last session's list. Everybody is kept, the teacher taps only those who left, and one press saves the class. */
export function ReturningLearners({ learners, grades, lastSession, busy, savingGradeId, onGrade, onSave }: {
  learners: Learner[];
  grades: readonly string[];
  lastSession: string | null;
  busy: boolean;
  savingGradeId: string | null;
  onGrade: (learner: Learner, grade: string) => void;
  onSave: (here: string[], left: string[]) => void;
}) {
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  if (learners.length === 0) return null;
  const left = learners.filter((l) => gone.has(l.id)).map((l) => l.id);
  const here = learners.filter((l) => !gone.has(l.id)).map((l) => l.id);
  const turn = (id: string) => setGone((now) => { const next = new Set(now); if (!next.delete(id)) next.add(id); return next; });
  return (
    <section id="returning-learners" className="scroll-mt-20 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 sm:p-4">
      <h3 className="text-base font-bold text-foreground">Who left this class?</h3>
      <p className="mt-0.5 text-sm text-foreground">
        {learners.length === 1 ? 'This learner was' : `These ${learners.length} learners were`} here last session{lastSession ? ` (${lastSession})` : ''}. Tap Left only for those who are gone, check the grades, then save.
      </p>
      <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-card">
        {learners.map((l) => {
          const name = l.full_name || 'Learner', out = gone.has(l.id);
          return (
            <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
              <p className={`min-w-0 flex-1 basis-40 break-words text-base font-bold ${out ? 'text-muted-foreground line-through' : 'text-foreground'}`}>{name}</p>
              {!out && <GradeSelect name={name} value={l.grade || ''} first={grades} disabled={busy || savingGradeId === l.id} onChange={(g) => onGrade(l, g)} />}
              <button type="button" disabled={busy} aria-pressed={out} aria-label={`${name} left`} onClick={() => turn(l.id)}
                className={`min-h-11 min-w-20 rounded-xl border px-4 text-sm font-bold disabled:opacity-50 ${out ? 'border-amber-700 bg-amber-700 text-white' : 'border-border bg-card text-foreground hover:border-amber-600'}`}>
                Left
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" disabled={busy} onClick={() => onSave(here, left)}
        className="mt-3 min-h-12 w-full rounded-xl bg-emerald-700 px-5 text-base font-bold text-white hover:bg-emerald-800 disabled:opacity-50 sm:w-auto">
        {busy ? 'Saving…' : `Save: ${here.length} here, ${left.length} left`}
      </button>
    </section>
  );
}
