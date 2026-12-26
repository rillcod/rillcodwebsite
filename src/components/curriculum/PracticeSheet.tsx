'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { SchemeWeek, TermScheme } from '@/lib/academic/term-scheme';
import { printHtml } from '@/lib/print/print-document';
import { teamWorkIn } from '@/lib/teams/teams';
import { usePractice } from '@/components/practice/HomePractice';
import { buildPracticeSheetHTML, practiceWords } from '@/lib/workbook/practice-sheet';
import { sendSheet, sheetPicture, type SendResult } from '@/lib/workbook/sheet-picture';

const BUTTON = 'inline-flex min-h-11 flex-1 touch-manipulation items-center justify-center rounded-xl border px-4 text-sm font-semibold disabled:opacity-50';

/** Drawn ahead of the tap: a phone only opens its share box straight after a touch. */
export function useSheetPicture(html: string, name: string): { picture: File | null; drawing: boolean } {
  const [done, setDone] = useState<{ html: string; picture: File | null } | null>(null);
  useEffect(() => {
    if (!html) return;
    let current = true;
    sheetPicture(html, name).catch(() => null).then((picture) => { if (current) setDone({ html, picture }); });
    return () => { current = false; };
  }, [html, name]);
  const mine = done?.html === html ? done : null;
  return { picture: mine?.picture ?? null, drawing: !!html && !mine };
}

export const SENT_NOTE: Partial<Record<SendResult, string>> = {
  saved: 'The picture of the sheet was saved on this device. Attach it to the message in WhatsApp.',
  words: 'The picture could not be made, but the message has everything the learner needs.',
};

/** See the sheet, then send it or print it. No printer is needed at home. */
export function PracticeSheet({ scheme, week, words, planId, onClose }: {
  scheme: Pick<TermScheme, 'courseTitle' | 'termLabel' | 'className'> & Partial<Pick<TermScheme, 'weeks' | 'carriedIn'>>; week: SchemeWeek;
  /** The message to go with it. Left out, the sheet's own words are used. */
  words?: string;
  /** The class plan, for its teacher: the message then carries the game link. */
  planId?: string | null; onClose: () => void;
}) {
  const { link, loading } = usePractice(planId, week.week);
  const box = useRef<HTMLDialogElement>(null);
  const [note, setNote] = useState('');
  const { courseTitle, termLabel, className, weeks, carriedIn } = scheme;
  const html = useMemo(() => buildPracticeSheetHTML({ courseTitle, termLabel, className, weeks, carriedIn }, week), [courseTitle, termLabel, className, weeks, carriedIn, week]);
  const { picture, drawing } = useSheetPicture(html, `Practice ${week.topic}`);
  const [shown, setShown] = useState('');
  useEffect(() => { if (!box.current?.open) box.current?.showModal(); }, []);
  useEffect(() => {
    if (!picture) return;
    const url = URL.createObjectURL(picture);
    setShown(url);
    return () => URL.revokeObjectURL(url);
  }, [picture]);
  return (
    <dialog ref={box} onClose={onClose} aria-label={`Practice sheet: ${week.topic}`}
      className="m-auto max-h-[94dvh] w-[min(40rem,94vw)] overflow-hidden rounded-2xl border border-border bg-card p-0 text-foreground backdrop:bg-black/60">
      <div className="flex max-h-[94dvh] flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-border p-4">
          <div className="min-w-0 text-sm">
            <h2 className="break-words text-base font-bold">{week.topic}</h2>
            <p className="text-muted-foreground">No printer needed. The learner can use the picture and an exercise book.</p>
          </div>
          <button type="button" onClick={() => box.current?.close()} className="min-h-11 shrink-0 px-2 text-sm font-semibold text-primary">Close</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto bg-muted p-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- drawn on this device, so there is nothing to optimise */}
          {shown ? <img src={shown} alt={`Practice sheet for ${week.topic}`} className="mx-auto w-full rounded-lg" />
            : <p role="status" className="py-24 text-center text-sm">{drawing ? 'Drawing the sheet…' : 'The picture could not be made. You can still print it or send the words.'}</p>}
        </div>
        <div className="space-y-2 border-t border-border p-4">
          {note && <p role="status" className="text-sm">{note}</p>}
          <div className="flex gap-2">
            <button type="button" disabled={drawing || loading} onClick={() => void sendSheet(words ?? practiceWords(week, link, scheme, teamWorkIn(courseTitle, scheme.weeks ?? [], week)), picture).then((result) => setNote(SENT_NOTE[result] ?? ''))}
              className={`${BUTTON} border-transparent bg-primary text-primary-foreground`}>Send on WhatsApp</button>
            <button type="button" onClick={() => void printHtml(html)} className={`${BUTTON} border-border bg-card`}>Print</button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
