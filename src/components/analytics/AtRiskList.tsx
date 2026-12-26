'use client';

import { useCallback, useEffect, useState } from 'react';
import type { NeedsHelp } from '@/lib/analytics/needs-help';

type Read = { learners: NeedsHelp[]; known: number; total: number };
const FIRST = 12;

/** Learners who need help now, and why. It says so when the records are missing, and never guesses. */
export function AtRiskList({ schoolId, classId }: { schoolId?: string; classId?: string }) {
  const [read, setRead] = useState<Read | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);

  const load = useCallback(() => {
    const query = new URLSearchParams({ ...(schoolId && { school_id: schoolId }), ...(classId && { class_id: classId }) });
    setFailed(false); setRead(null);
    return fetch(`/api/analytics/at-risk?${query}`).then(async (reply) => { if (!reply.ok) throw new Error(); setRead((await reply.json()).data); }).catch(() => setFailed(true));
  }, [schoolId, classId]);
  useEffect(() => { void load(); }, [load]);

  if (failed) return <p role="alert" className="text-[15px] text-foreground">The records could not be read just now. <button type="button" onClick={() => void load()} className="min-h-11 font-semibold text-primary underline">Try again</button></p>;
  if (!read) return <div aria-busy className="space-y-3">{[1, 2, 3].map((row) => <div key={row} className="h-16 animate-pulse rounded-xl bg-muted/50" />)}</div>;
  if (!read.known) return <p className="text-[15px] text-foreground">Nothing has been recorded this term yet. This list fills by itself from the class register and from marked work.</p>;
  const from = `From the records of ${read.known} of ${read.total} learners.`;
  if (!read.learners.length) return <p className="text-[15px] text-foreground">Nobody needs extra help right now. {from}</p>;
  const shown = all ? read.learners : read.learners.slice(0, FIRST);
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{read.learners.length === 1 ? '1 learner needs' : `${read.learners.length} learners need`} someone to look in. {from}</p>
      <ul className="divide-y divide-border rounded-xl border border-border">
        {shown.map((learner) => (
          <li key={learner.id} className="p-4">
            <p className="break-words text-[15px] font-semibold text-foreground">{learner.name}<span className="font-normal text-muted-foreground"> · {learner.className}</span></p>
            {learner.reasons.map((reason) => <p key={reason} className="mt-0.5 text-[15px] text-foreground">{reason}</p>)}
          </li>
        ))}
      </ul>
      {read.learners.length > shown.length && <button type="button" onClick={() => setAll(true)} className="min-h-11 text-[15px] font-semibold text-primary underline">Show all {read.learners.length}</button>}
    </div>
  );
}
