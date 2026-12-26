'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { closeLooks, notesParts } from '@/lib/lessons/notes-parts';
import { MagnifyingGlassIcon } from '@/lib/icons';
import { Part } from './LessonParts';

/** The notes a learner keeps. Fine details stand out, and the answers wait until the learner has tried. */
export function LessonNotes({ notes, words }: { notes: string; words: (text: string) => ReactNode }) {
  const parts = useMemo(() => notesParts(notes), [notes]);
  return (
    <div className="space-y-4">
      {parts.map((part, at) => (
        <Part key={at} title={part.title || undefined} tone={part.kind === 'mistake' ? '!border-amber-600/40 !bg-amber-500/10' : ''}>
          <div className="space-y-4">
            {closeLooks(part.text).map((piece, place) => piece.close ? (
              <div key={place} className="flex gap-3 rounded-xl border border-sky-600/30 bg-sky-500/10 p-4">
                <MagnifyingGlassIcon aria-hidden className="mt-1 h-5 w-5 shrink-0 text-sky-700 dark:text-sky-300" />
                <div className="min-w-0 flex-1"><p className="text-sm font-bold text-foreground">Look closely</p>{words(piece.text)}</div>
              </div>
            ) : <div key={place} className="min-w-0 break-words">{words(piece.text)}</div>)}
            {part.questions.length > 0 && (
              <ol className="space-y-3">{part.questions.map((one, place) => <Question key={place} number={place + 1} ask={words(one.ask)} answer={words(one.answer)} />)}</ol>
            )}
          </div>
        </Part>
      ))}
    </div>
  );
}

function Question({ number, ask, answer }: { number: number; ask: ReactNode; answer: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-xl border border-border p-4">
      <div className="flex gap-3"><span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/15 text-sm font-bold text-primary">{number}</span><div className="min-w-0 flex-1 break-words">{ask}</div></div>
      {open && <div className="mt-3 rounded-lg bg-emerald-500/10 p-3">{answer}</div>}
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-2 min-h-11 text-[15px] font-semibold text-primary underline underline-offset-2">{open ? 'Hide the answer' : 'I have tried. Show the answer'}</button>
    </li>
  );
}
