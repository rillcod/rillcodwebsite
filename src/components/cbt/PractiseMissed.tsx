'use client';

import { useEffect, useRef, useState } from 'react';
import CbtMarkdown from '@/components/cbt/CbtMarkdown';
import ExamIllustrationCard from '@/components/cbt/ExamIllustrationCard';
import { cbtKeyPlaces } from '@/lib/cbt/grading';
import { normalizeCbtOptions } from '@/lib/cbt/print-utils';

export type PractiseItem = { question: any; note?: string };

/**
 * One question at a time, until the right answer is found. A learner uses it for what they missed;
 * a teacher uses it on the board for what most of the class missed. Nothing is saved and no mark changes.
 */
export function PractiseMissed({ items, board = false, onClose }: { items: PractiseItem[]; board?: boolean; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState(0);
  const [tried, setTried] = useState<number[]>([]);
  const [first, setFirst] = useState(0);
  useEffect(() => { const dialog = box.current; dialog?.showModal(); return () => dialog?.close(); }, []);

  const item = items[at];
  const options = item ? normalizeCbtOptions(item.question.options, item.question.question_type) : [];
  const right = item ? cbtKeyPlaces(item.question, options) : [];
  const found = tried.some((place) => right.includes(place));
  const pick = (place: number) => {
    if (found || tried.includes(place)) return;
    if (!tried.length && right.includes(place)) setFirst(first + 1);
    setTried([...tried, place]);
  };
  const go = (to: number) => { setAt(to); setTried([]); if (!to) setFirst(0); box.current?.scrollTo(0, 0); };
  const big = board ? 'text-xl sm:text-2xl' : 'text-base';

  return (
    <dialog ref={box} aria-labelledby="practise-title" onClose={onClose} className={`m-auto max-h-[92dvh] ${board ? 'w-[min(64rem,calc(100vw-1.5rem))]' : 'w-[min(38rem,calc(100vw-1.5rem))]'} overflow-y-auto rounded-2xl border border-border bg-card p-0 text-foreground backdrop:bg-black/60`}>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-card px-5 py-3">
        <h2 id="practise-title" className="text-lg font-bold">{board ? 'What the class missed most' : 'Try again what you missed'}</h2>
        <button type="button" onClick={() => box.current?.close()} className="min-h-11 px-2 text-sm font-semibold text-primary">Close</button>
      </div>
      <div className="space-y-4 p-5">
        {item ? (
          <>
            <p className="text-sm text-muted-foreground">Question {at + 1} of {items.length}{item.note ? `. ${item.note}` : ''}</p>
            <CbtMarkdown text={item.question.question_text} className={`font-semibold leading-relaxed ${big}`} />
            <ExamIllustrationCard question={item.question} />
            <div className="grid gap-2">
              {options.map((option, place) => {
                const picked = tried.includes(place), good = found && right.includes(place);
                return (
                  <button key={place} type="button" onClick={() => pick(place)} disabled={!good && (found || picked)}
                    className={`flex min-h-12 items-center gap-3 rounded-lg border px-4 py-2.5 text-left ${big} ${good ? 'border-emerald-600 bg-emerald-500/15 font-semibold' : picked ? 'border-destructive bg-destructive/10' : found ? 'border-border text-muted-foreground' : 'border-border hover:border-primary'}`}>
                    <span className="shrink-0 font-bold">{String.fromCharCode(65 + place)}</span>
                    <CbtMarkdown text={option} className="min-w-0 flex-1 break-words" />
                    {(good || picked) && <span className="shrink-0 text-sm font-bold">{good ? 'Right' : 'Not this one'}</span>}
                  </button>
                );
              })}
            </div>
            {tried.length > 0 && !found && <p role="status" className="text-sm font-semibold">Not that one. Read the question again and choose another.</p>}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {found && <button type="button" onClick={() => go(at + 1)} className="min-h-12 flex-1 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground">{at + 1 < items.length ? 'Next question' : 'Finish'}</button>}
              {!found && <button type="button" onClick={() => setTried([...tried, right[0]])} className="min-h-11 text-sm font-semibold text-primary">Show the answer</button>}
            </div>
          </>
        ) : (
          <>
            <p className="text-lg font-bold">{board ? 'That is all of them.' : `You got ${first} of ${items.length} right the first time.`}</p>
            <p className="text-sm text-muted-foreground">{board ? 'Nothing was saved and no mark changed.' : 'This is practice. Your mark for the test stays the same.'}</p>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => go(0)} className="min-h-12 flex-1 rounded-lg border border-border px-5 text-sm font-semibold">Go again</button>
              <button type="button" onClick={() => box.current?.close()} className="min-h-12 flex-1 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground">Done</button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
