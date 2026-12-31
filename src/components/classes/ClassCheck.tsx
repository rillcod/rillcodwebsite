'use client';

import { useState } from 'react';
import { GradeSelect } from '@/components/classes/GradeSelect';
import { canonicalGrade, SINGLE_GRADES } from '@/lib/classes/naming';

type Learner = { id: string; full_name?: string | null; grade?: string | null; session_status?: string | null };
export type Checked = { id: string; grade: string };

const LINK = 'inline-flex min-h-11 items-center text-sm font-semibold text-primary disabled:opacity-50';
const waits = (l: Learner) => l.session_status === 'carryover_unconfirmed';

/** One class up or down. A grade we do not know stays unknown, so it is asked and never guessed. */
export function stepGrade(grade: string, by: 1 | -1): string {
  const at = (SINGLE_GRADES as readonly string[]).indexOf(canonicalGrade(grade) ?? '');
  return at < 0 ? grade : SINGLE_GRADES[at + by] ?? grade;
}

/**
 * The one place that says who is in a class this session, who left, and what class each is in.
 * It opens by itself for last session's names. The whole class can be checked the same way at any time.
 */
export function ClassCheck({ learners, whole = false, grades, lastSession, busy, onSave, onClose }: {
  learners: readonly Learner[];
  /** Everybody in the class, not only last session's names. */
  whole?: boolean;
  /** The grades this class has. */
  grades: readonly string[];
  lastSession: string | null;
  busy: boolean;
  onSave: (here: Checked[], left: string[]) => void;
  onClose?: () => void;
}) {
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [chosen, setChosen] = useState<Readonly<Record<string, string>>>({});
  const [ask, setAsk] = useState('');
  if (learners.length === 0) return null;

  const gradeOf = (l: Learner) => chosen[l.id] ?? canonicalGrade(l.grade) ?? l.grade?.trim() ?? (grades.length === 1 ? grades[0] : '');
  const left = learners.filter((l) => gone.has(l.id));
  const here = learners.filter((l) => !gone.has(l.id));
  const noGrade = here.filter((l) => !gradeOf(l));
  const changed = gone.size > 0 || Object.keys(chosen).length > 0;
  const turn = (id: string) => { setAsk(''); setGone((now) => { const next = new Set(now); if (!next.delete(id)) next.add(id); return next; }); };
  const step = (by: 1 | -1) => {
    setAsk('');
    // Learners already checked this session have moved up before, so only the waiting ones move while any wait.
    const some = here.some(waits) ? here.filter(waits) : here;
    setChosen((now) => ({ ...now, ...Object.fromEntries(some.filter(gradeOf).map((l) => [l.id, stepGrade(gradeOf(l), by)])) }));
  };

  const save = () => {
    if (noGrade.length > 0) return setAsk(`Choose the class first for ${noGrade.map((l) => l.full_name || 'Learner').join(', ')}.`);
    if (!ask) {
      // A long list with nobody gone is often a list nobody read. It is asked once more.
      if (!whole && left.length === 0 && here.length > 5) return setAsk(`You have not marked anybody as gone. Did all ${here.length} come back this session? If you are not sure, check the names first.`);
      const wereHere = left.filter((l) => !waits(l));
      if (wereHere.length > 0) return setAsk(`${wereHere.map((l) => l.full_name || 'Learner').join(', ')} ${wereHere.length === 1 ? 'was' : 'were'} marked as here this session. Take ${wereHere.length === 1 ? 'this learner' : 'them'} off the class? The results are kept.`);
    }
    onSave(here.map((l) => ({ id: l.id, grade: gradeOf(l) })), left.map((l) => l.id));
  };
  const sure = ask !== '' && noGrade.length === 0;

  return (
    <section id="returning-learners" className={`scroll-mt-20 rounded-2xl border p-3 sm:p-4 ${whole ? 'border-emerald-600/40 bg-emerald-500/10' : 'border-amber-500/40 bg-amber-500/10'}`}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-base font-bold text-foreground">{whole ? 'Check names and classes' : 'Who left this class?'}</h3>
        {onClose && <button type="button" onClick={onClose} className="min-h-11 shrink-0 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground">Close</button>}
      </div>
      <p className="mt-0.5 text-sm text-foreground">
        {whole ? 'Everybody in this class.' : `${learners.length === 1 ? 'This learner was' : `These ${learners.length} learners were`} here last session${lastSession ? ` (${lastSession})` : ''}.`} Tap Left only for those who are gone, check the class each one is in, then save.
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-x-5">
        <button type="button" disabled={busy || here.length === 0} onClick={() => step(1)} className={LINK}>Move all up one class</button>
        <button type="button" disabled={busy || here.length === 0} onClick={() => step(-1)} className={LINK}>Down one</button>
        <button type="button" disabled={busy} onClick={() => { setAsk(''); setGone(left.length === learners.length ? new Set() : new Set(learners.map((l) => l.id))); }} className={LINK}>
          {left.length === learners.length ? 'Nobody left' : 'All of them left'}
        </button>
        {changed && <button type="button" disabled={busy} onClick={() => { setAsk(''); setGone(new Set()); setChosen({}); }} className={LINK}>Start again</button>}
      </div>
      <ul className="mt-2 divide-y divide-border rounded-xl border border-border bg-card">
        {learners.map((l) => {
          const name = l.full_name || 'Learner', out = gone.has(l.id), was = canonicalGrade(l.grade) ?? l.grade?.trim() ?? '', now = gradeOf(l);
          return (
            <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
              <p className={`min-w-0 flex-1 basis-40 break-words text-base font-bold ${out ? 'text-muted-foreground line-through' : 'text-foreground'}`}>
                {name}
                {!out && was && now !== was && <span className="block text-sm font-normal text-muted-foreground">Was {was}</span>}
              </p>
              {!out && <GradeSelect name={name} value={now} first={grades} disabled={busy} onChange={(g) => { setAsk(''); setChosen((c) => ({ ...c, [l.id]: g })); }} />}
              <button type="button" disabled={busy} aria-pressed={out} aria-label={`${name} left`} onClick={() => turn(l.id)}
                className={`min-h-11 min-w-20 rounded-xl border px-4 text-sm font-bold disabled:opacity-50 ${out ? 'border-amber-700 bg-amber-700 text-white' : 'border-border bg-card text-foreground hover:border-amber-600'}`}>
                Left
              </button>
            </li>
          );
        })}
      </ul>
      {ask && <p role="alert" className="mt-3 break-words rounded-xl border border-amber-700/40 bg-card p-3 text-sm font-semibold text-foreground">{ask}</p>}
      <button type="button" disabled={busy} onClick={save}
        className="mt-3 min-h-12 w-full rounded-xl bg-emerald-700 px-5 text-base font-bold text-white hover:bg-emerald-800 disabled:opacity-50 sm:w-auto">
        {busy ? 'Saving…' : sure ? (left.length ? `Yes, save: ${here.length} here, ${left.length} left` : `Yes, all ${here.length} are here`) : `Save: ${here.length} here, ${left.length} left`}
      </button>
    </section>
  );
}
