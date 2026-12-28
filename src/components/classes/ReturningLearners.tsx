'use client';

import { useState } from 'react';
import { GradeSelect } from '@/components/classes/GradeSelect';
import { askIfStillHere } from '@/lib/classes/returning-words';

type Learner = { id: string; full_name?: string | null; grade?: string | null };

const FEW = 8;

/** Learners from last session, asked about one by one and by name, so nobody is kept or taken out by accident. */
export function ReturningLearners({ learners, grades, lastSession, thisSession, busy, savingGradeId, onGrade, onHere, onLeft }: {
  learners: Learner[];
  grades: readonly string[];
  lastSession: string | null;
  thisSession: string;
  busy: boolean;
  savingGradeId: string | null;
  onGrade: (learner: Learner, grade: string) => void;
  onHere: (ids: string[]) => void;
  onLeft: (learner: Learner) => void;
}) {
  const [all, setAll] = useState(false);
  if (learners.length === 0) return null;
  const { ask } = askIfStillHere(learners.map((l) => l.full_name || 'Learner'), lastSession, thisSession);
  const shown = all ? learners : learners.slice(0, FEW);
  return (
    <section id="returning-learners" className="scroll-mt-20 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 sm:p-4">
      <h3 className="text-base font-bold text-foreground">
        {learners.length === 1 ? 'This learner was' : `These ${learners.length} learners were`} in this class last session{lastSession ? ` (${lastSession})` : ''}
      </h3>
      <p className="mt-0.5 text-sm text-foreground">{ask} Answer for each one.</p>
      <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-card">
        {shown.map((l) => {
          const name = l.full_name || 'Learner';
          return (
            <li key={l.id} className="p-3 sm:flex sm:items-center sm:gap-3">
              <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
                <p className="min-w-0 break-words text-base font-bold text-foreground">{name}</p>
                <GradeSelect name={name} value={l.grade || ''} first={grades} disabled={busy || savingGradeId === l.id} onChange={(g) => onGrade(l, g)} />
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:mt-0 sm:flex">
                <button type="button" disabled={busy} aria-label={`${name} is still here`} onClick={() => onHere([l.id])}
                  className="min-h-11 rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50">
                  Still here
                </button>
                <button type="button" disabled={busy} aria-label={`${name} has left`} onClick={() => onLeft(l)}
                  className="min-h-11 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:border-amber-600 disabled:opacity-50">
                  Has left
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {(learners.length > FEW || learners.length > 1) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {learners.length > FEW && (
            <button type="button" onClick={() => setAll((v) => !v)} className="min-h-11 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground">
              {all ? 'Show fewer' : `Show all ${learners.length} names`}
            </button>
          )}
          {learners.length > 1 && (learners.length <= FEW || all) && (
            <button type="button" disabled={busy} onClick={() => onHere(learners.map((l) => l.id))} className="min-h-11 rounded-xl border border-emerald-700/50 bg-card px-4 text-sm font-semibold text-emerald-800 hover:bg-emerald-500/10 disabled:opacity-50 dark:text-emerald-300">
              All {learners.length} are still here
            </button>
          )}
        </div>
      )}
    </section>
  );
}
