'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import ReadAloud from '@/components/ai/ReadAloud';
import type { SimplePart } from '@/lib/lessons/simpler';

/** The same lesson in simpler English. The lesson itself stays as it is. */
export function SimplerWords({ lessonId, title, onClose }: { lessonId: string; title: string; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [parts, setParts] = useState<SimplePart[] | null>(null);
  const [staff, setStaff] = useState(false);
  const [problem, setProblem] = useState('');
  const load = useCallback(async (again = false) => {
    setParts(null); setProblem('');
    try {
      const res = await fetch(`/api/lessons/${lessonId}/simple`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(again ? { again } : {}) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'That did not work. Please try again.');
      setParts(json.data.parts); setStaff(json.data.staff);
    } catch (error) { setProblem(error instanceof TypeError ? 'Check your internet and try again.' : (error as Error).message); }
  }, [lessonId]);
  useEffect(() => { const dialog = box.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <dialog ref={box} aria-labelledby="simple-title" onClose={onClose} className="m-auto max-h-[94dvh] w-[min(44rem,calc(100vw-1rem))] overflow-y-auto rounded-2xl border border-border bg-card p-0 text-foreground backdrop:bg-black/60">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-card px-5 py-3">
        <h2 id="simple-title" className="min-w-0 break-words text-lg font-bold">In simpler words<span className="block text-sm font-normal text-muted-foreground">{title}</span></h2>
        <button type="button" onClick={() => box.current?.close()} className="min-h-11 shrink-0 px-2 text-sm font-semibold text-primary">Close</button>
      </div>
      <div className="space-y-6 p-5">
        {!parts && !problem && <p role="status" className="text-base">Making the words simpler. The first time can take a minute…</p>}
        {problem && <><p role="alert" className="text-base">{problem}</p><button type="button" onClick={() => void load()} className="min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground">Try again</button></>}
        {parts?.map((part, at) => (
          <section key={at}>
            {part.title && <h3 className="text-lg font-bold">{part.title}</h3>}
            <p className="mt-1 whitespace-pre-line break-words text-lg leading-8">{part.words}</p>
            <ReadAloud text={part.words} describes={part.title || `part ${at + 1}`} className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-4 text-sm font-semibold text-foreground disabled:opacity-50" />
          </section>
        ))}
        {parts && (
          <div className="border-t border-border pt-4 text-sm text-muted-foreground">
            <p>{staff ? 'AI wrote these words from your lesson. Your learners see the same ones, so please read them.' : 'AI made these words simpler. If something looks wrong, ask your teacher.'} Questions, code and home practice are in the lesson.</p>
            {staff && <button type="button" onClick={() => void load(true)} className="min-h-11 font-semibold text-primary">Not good enough? Write it again</button>}
          </div>
        )}
      </div>
    </dialog>
  );
}
