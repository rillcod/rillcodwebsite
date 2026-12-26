'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { schemeWeeks, type TermScheme } from '@/lib/academic/term-scheme';
import { printHtml } from '@/lib/print/print-document';
import { lessonsWithoutPage } from '@/lib/workbook/lesson-guide';
import { bookCost, buildTermBookHTML } from '@/lib/workbook/term-book';

const button = (main: boolean) => `inline-flex min-h-11 touch-manipulation items-center justify-center rounded-xl border px-4 text-sm font-bold disabled:opacity-60 ${main ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground hover:bg-muted'}`;

/** The activity book of a part the office is still writing: what is missing, and how it will look before a school gets it. */
export function PartBook({ weeks: rows, course, grade, part, onWrite }: { weeks: unknown[]; course: string; grade: string; part: string; onWrite: () => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const weeks = useMemo(() => schemeWeeks({ weeks: rows }, null), [rows]);
  const lessons = weeks.filter((week) => week.kind === 'lesson');
  const missing = useMemo(() => lessonsWithoutPage(weeks, { className: grade, courseTitle: course }), [weeks, grade, course]);
  if (!lessons.length) return null;
  const write = async () => { setBusy(true); try { await onWrite(); } finally { setBusy(false); } };
  return (
    <section aria-label="Activity book" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
      <div className="min-w-0 flex-1 basis-60 text-sm leading-6" aria-live="polite">
        <h2 className="font-bold text-foreground">Activity book</h2>
        <p className="text-muted-foreground">
          {busy ? 'Writing the pages. This takes a minute or two.'
            : missing.length ? `${missing.length} of ${lessons.length} lessons still need their own activity page.`
              : `All ${lessons.length} lessons have an activity page.`}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {missing.length > 0 && <button type="button" disabled={busy} onClick={() => void write()} className={button(true)}>{busy ? 'Writing…' : 'Write activity pages'}</button>}
        <button type="button" disabled={busy} onClick={() => setOpen(true)} className={button(!missing.length)}>See the book</button>
      </div>
      {open && <Preview scheme={{ id: 'draft', classId: '', className: grade, schoolName: '', courseTitle: course, termLabel: part, currentWeek: null, state: 'undated', weeks }} onClose={() => setOpen(false)} />}
    </section>
  );
}

function Preview({ scheme, onClose }: { scheme: TermScheme; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [teacher, setTeacher] = useState(false);
  useEffect(() => { if (!box.current?.open) box.current?.showModal(); }, []);
  const html = useMemo(() => buildTermBookHTML(scheme, { teacher }), [scheme, teacher]);
  const { pages, sheets } = bookCost(html);
  return (
    <dialog ref={box} onClose={onClose} aria-label="Activity book" className="m-auto max-h-[96dvh] w-[min(56rem,96vw)] overflow-hidden rounded-2xl border border-border bg-card p-0 text-foreground backdrop:bg-black/60">
      <div className="flex h-[94dvh] flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-border p-4">
          <div className="min-w-0"><h2 className="break-words text-lg font-bold">{scheme.courseTitle} activity book</h2><p className="text-sm text-muted-foreground">{scheme.termLabel}. {pages} pages on {sheets} sheets. This is how it will print after you release it.</p></div>
          <button type="button" onClick={() => box.current?.close()} className="min-h-11 shrink-0 px-2 text-sm font-semibold text-primary">Close</button>
        </div>
        <iframe title="Activity book" sandbox="" srcDoc={html.replace('</head>', '<style>body{zoom:.45;background:#d4d4d4!important}@media (min-width:700px){body{zoom:.9}}.page{margin:0 auto 14px}</style></head>')} className="min-h-0 w-full flex-1 border-0 bg-white" />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border p-4">
          <div className="flex gap-2">{([[false, 'Learner’s copy'], [true, 'With answers']] as const).map(([on, label]) => <button key={label} type="button" aria-pressed={teacher === on} onClick={() => setTeacher(on)} className={button(teacher === on)}>{label}</button>)}</div>
          <button type="button" onClick={() => printHtml(html)} className={button(false)}>Print</button>
        </div>
      </div>
    </dialog>
  );
}
