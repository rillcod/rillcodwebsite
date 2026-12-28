'use client';

import { useMemo, useState } from 'react';
import { MAIN_BUTTON, PLAIN_BUTTON } from '@/components/people/PeopleList';

export type UnlinkedRow = {
  studentUserId: string; fullName: string; schoolName: string | null; className: string | null;
  parentName: string | null; /** Named this child, or one like them, on a form. */ onForm: string | null;
  parentEmail: string | null; parentPhone: string | null; scanCode: string; scanUrl: string;
};
const FEW = 50;
const MOST = 50;

/** Each child with what we know of the parent, so nobody has to wonder whose name is shown. */
export function LearnersWithoutParent({ rows, loading, inviting, onInvite, onJoin }: {
  rows: readonly UnlinkedRow[]; loading: boolean; inviting: boolean; onInvite: (ids: string[]) => Promise<void>; onJoin: (row: UnlinkedRow) => void;
}) {
  const [find, setFind] = useState('');
  const [many, setMany] = useState(FEW);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const knows = (r: UnlinkedRow) => Number(Boolean(r.parentName || r.onForm)) * 2 + Number(Boolean(r.parentEmail || r.parentPhone));
  const shown = useMemo(() => {
    const q = find.trim().toLowerCase();
    // Those we know something about can be joined first.
    return rows.filter((r) => !q || [r.fullName, r.parentName, r.onForm, r.schoolName, r.className, r.parentPhone, r.parentEmail].join(' ').toLowerCase().includes(q)).sort((a, b) => knows(b) - knows(a) || a.fullName.localeCompare(b.fullName));
  }, [rows, find]);
  const canInvite = shown.filter((r) => r.parentEmail);

  return (
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <p className="mb-3 text-sm text-muted-foreground"><b className="text-foreground">{rows.length.toLocaleString()} {rows.length === 1 ? 'learner has' : 'learners have'} no parent joined yet.</b> Those whose parent we know something about come first.</p>
      <input type="search" aria-label="Find a learner" value={find} onChange={(e) => { setFind(e.target.value); setPicked(new Set()); setMany(FEW); }} placeholder="Find a child, parent, class or school…" className="min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground" />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{shown.length === 1 ? '1 learner' : `${shown.length.toLocaleString()} learners`}, {canInvite.length} with a parent’s email</p>
        {canInvite.length > 0 && <div className="flex flex-wrap gap-2">
          <button type="button" className={PLAIN_BUTTON} onClick={() => setPicked(picked.size ? new Set() : new Set(canInvite.slice(0, MOST).map((r) => r.studentUserId)))}>{picked.size ? 'Clear' : `Pick ${Math.min(MOST, canInvite.length)}`}</button>
          <button type="button" disabled={!picked.size || inviting} className={MAIN_BUTTON} onClick={() => void onInvite([...picked]).then(() => setPicked(new Set()))}>{inviting ? 'Sending…' : `Email ${picked.size || ''} picked`}</button>
        </div>}
      </div>
      {loading && !rows.length ? <p className="py-8 text-center text-muted-foreground">Loading…</p>
        : !shown.length ? <p className="py-8 text-center text-muted-foreground">{find ? 'Nobody by that name.' : 'Every learner has a parent joined.'}</p> : (
          <ul className="mt-2 divide-y divide-border">
            {shown.slice(0, many).map((r) => (
              <li key={r.studentUserId} className="flex flex-wrap items-center gap-3 py-3">
                {r.parentEmail && <input type="checkbox" aria-label={`Pick ${r.fullName}`} className="h-5 w-5 shrink-0 accent-primary" checked={picked.has(r.studentUserId)} disabled={!picked.has(r.studentUserId) && picked.size >= MOST} onChange={() => setPicked((old) => { const next = new Set(old); if (!next.delete(r.studentUserId)) next.add(r.studentUserId); return next; })} />}
                <div className="min-w-0 flex-1 basis-56 text-sm">
                  <p className="break-words"><span className="text-muted-foreground">Child: </span><b className="text-foreground">{r.fullName}</b><span className="text-muted-foreground">{[r.className, r.schoolName].filter(Boolean).map((x) => `, ${x}`).join('')}</span></p>
                  <p className="break-words"><span className="text-muted-foreground">Parent: </span>{r.parentName ? <b className="text-foreground">{r.parentName}</b> : r.onForm ? <span className="text-foreground">may be <b>{r.onForm}</b>, from a form</span> : <span className="text-muted-foreground">not known yet</span>}</p>
                  {(r.parentPhone || r.parentEmail) && <p className="break-words text-muted-foreground">{[r.parentPhone, r.parentEmail].filter(Boolean).join(', ')}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={PLAIN_BUTTON} onClick={() => onJoin(r)}>Join a parent</button>
                  <a href={r.scanUrl} target="_blank" rel="noreferrer" aria-label={`Open the card page of ${r.fullName}`} className={PLAIN_BUTTON}>Card page</a>
                </div>
              </li>
            ))}
          </ul>
        )}
      {shown.length > many && <button type="button" className={`${PLAIN_BUTTON} mt-2 w-full`} onClick={() => setMany((n) => n + FEW)}>Show more ({(shown.length - many).toLocaleString()} left)</button>}
    </section>
  );
}
