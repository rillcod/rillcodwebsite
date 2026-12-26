'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TermScheme } from '@/lib/academic/term-scheme';
import { printHtml } from '@/lib/print/print-document';
import type { SessionTerm } from '@/lib/workbook/session-terms';
import { bookTerms, buildTermBookHTML, termBookCost, type BookChoice } from '@/lib/workbook/term-book';

const CHIP = 'inline-flex min-h-11 touch-manipulation items-center justify-center rounded-xl border px-4 text-sm font-semibold disabled:opacity-50';
const chip = (on: boolean) => `${CHIP} ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground'}`;
const PAGES: Array<[NonNullable<BookChoice['pages']>, string]> = [['auto', 'Best for this class'], ['one', 'One page'], ['two', 'Two pages']];

/** Make the right book: one class, one course, and the terms and lessons that belong in it. */
export function ActivityBook({ scheme, onClose }: { scheme: TermScheme; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [session, setSession] = useState<{ number: number | null; terms: SessionTerm[]; scan?: Record<string, string> } | null>(null);
  const [problem, setProblem] = useState('');
  const [picked, setPicked] = useState<number[] | null>(null);
  const [skip, setSkip] = useState<string[]>([]);
  const [pages, setPages] = useState<NonNullable<BookChoice['pages']>>('auto');
  const [teacher, setTeacher] = useState(false);
  const [width, setWidth] = useState(0);
  const frame = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setProblem('');
    try {
      const res = await fetch(`/api/curricula/activity-book?plan=${encodeURIComponent(scheme.id)}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setSession(json.data);
    } catch (error) {
      setProblem(error instanceof Error && error.message ? error.message : 'Check your internet and try again.');
    }
  }, [scheme.id]);
  useEffect(() => { if (!box.current?.open) box.current?.showModal(); void load(); }, [load]);
  useEffect(() => {
    if (!frame.current) return;
    const watch = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    watch.observe(frame.current);
    return () => watch.disconnect();
  }, []);

  const terms = useMemo(() => session?.terms ?? [], [session]);
  const now = session?.number ?? null;
  const ready = terms.filter((term) => term.weeks.length || term.number === now).map((term) => term.number as number);
  const chosen = useMemo(() => picked ?? (now ? [now] : []), [picked, now]);
  const choice = useMemo<BookChoice>(() => ({ session: terms, number: now, terms: chosen, skip, pages, teacher, scan: session?.scan }), [terms, now, chosen, skip, pages, teacher, session]);
  const lessons = useMemo(() => bookTerms(scheme, { ...choice, skip: [] }), [scheme, choice]);
  const empty = !bookTerms(scheme, choice).length;
  const html = useMemo(() => (empty ? '' : buildTermBookHTML(scheme, choice)), [scheme, choice, empty]);
  const cost = termBookCost(scheme, choice);
  const drafts = terms.filter((term) => chosen.includes(term.number) && term.source === 'draft').map((term) => term.label);
  const again = terms.filter((term) => chosen.includes(term.number) && term.repeats).map((term) => term.label);
  const whole = ready.length > 1 && ready.every((number) => chosen.includes(number));
  const toggle = (number: number) => {
    const next = chosen.includes(number) ? chosen.filter((item) => item !== number) : [...chosen, number].sort();
    if (next.length) setPicked(next);
  };
  const zoom = width ? Math.min(1, (width - 20) / 800) : 0.5;

  return (
    <dialog ref={box} onClose={onClose} aria-label="Make an activity book"
      className="m-auto max-h-[96dvh] w-[min(68rem,96vw)] overflow-hidden rounded-2xl border border-border bg-card p-0 text-foreground backdrop:bg-black/60">
      <div className="flex h-[96dvh] flex-col lg:h-[90dvh]">
        <div className="flex items-start justify-between gap-3 border-b border-border p-4">
          <div className="min-w-0"><h2 className="break-words text-lg font-bold">{scheme.courseTitle} activity book</h2><p className="break-words text-sm text-muted-foreground">For {scheme.className}. One book is one course.</p></div>
          <button type="button" onClick={() => box.current?.close()} className="min-h-11 shrink-0 px-2 text-sm font-semibold text-primary">Close</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto lg:grid lg:grid-cols-[22rem_1fr] lg:overflow-hidden">
          <div className="space-y-5 p-4 text-sm lg:overflow-y-auto">
            {problem && <div role="alert" className="space-y-2"><p className="font-semibold">{problem} You can still make the book for the part this class is on.</p><button type="button" onClick={() => void load()} className={chip(false)}>Try again</button></div>}
            {!session && !problem && <p role="status">Finding the parts of this course…</p>}
            {terms.length > 0 && (
              <fieldset className="space-y-2">
                <legend className="mb-2 font-semibold">Which parts?</legend>
                <div className="flex flex-wrap gap-2">
                  {terms.map((term) => <button key={term.number} type="button" aria-pressed={chosen.includes(term.number)} disabled={!ready.includes(term.number)} onClick={() => toggle(term.number)} className={chip(chosen.includes(term.number))}>{term.label}</button>)}
                  {ready.length > 1 && <button type="button" aria-pressed={whole} onClick={() => setPicked(whole && now ? [now] : ready)} className={chip(whole)}>{ready.length === 3 ? 'Whole course' : 'All ready parts'}</button>}
                </div>
                {terms.some((term) => !ready.includes(term.number)) && <p className="text-muted-foreground">{terms.filter((term) => !ready.includes(term.number)).map((term) => term.label).join(' and ')}: topics are not released yet.</p>}
                {drafts.length > 0 && <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3"><strong>{drafts.join(' and ')} is not released yet.</strong> Topics may still change, so release it before you print for learners.</p>}
                {again.length > 0 && <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3"><strong>{again.join(' and ')} repeats lessons from an earlier part.</strong> Ask the office to release the new topics before you print.</p>}
              </fieldset>
            )}
            <fieldset>
              <legend className="mb-2 font-semibold">Who is it for?</legend>
              <div className="flex flex-wrap gap-2">{([[false, 'Learners'], [true, 'Teacher, with answers']] as const).map(([on, label]) => <button key={label} type="button" aria-pressed={teacher === on} onClick={() => setTeacher(on)} className={chip(teacher === on)}>{label}</button>)}</div>
            </fieldset>
            <fieldset>
              <legend className="mb-2 font-semibold">Pages for each lesson</legend>
              <div className="flex flex-wrap gap-2">{PAGES.map(([key, label]) => <button key={key} type="button" aria-pressed={pages === key} onClick={() => setPages(key)} className={chip(pages === key)}>{label}</button>)}</div>
            </fieldset>
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-primary">Choose lessons</summary>
              {lessons.map((term) => (
                <fieldset key={term.label} className="mb-3">
                  <legend className="font-semibold">{term.label}</legend>
                  {term.weeks.map((week) => (
                    <label key={week.key} className="flex min-h-11 items-center gap-3">
                      <input type="checkbox" className="h-5 w-5 shrink-0" checked={!skip.includes(week.key)} onChange={() => setSkip((old) => (old.includes(week.key) ? old.filter((key) => key !== week.key) : [...old, week.key]))} />
                      <span className="min-w-0 break-words">{week.label}: {week.topic}</span>
                    </label>
                  ))}
                </fieldset>
              ))}
            </details>
          </div>
          <div ref={frame} className="h-[70dvh] bg-muted lg:h-full">
            {html ? <iframe title="Activity book preview" sandbox="" srcDoc={html.replace('</head>', `<style>body{zoom:${zoom.toFixed(3)}}.page{margin-bottom:12px}body{background:#d4d4d4!important}</style></head>`)} className="h-full w-full border-0 bg-white" />
              : <p className="p-10 text-center text-sm">Choose at least one lesson.</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4 text-sm">
          <p>{empty ? 'No lessons chosen' : `${cost.pages} pages, about ₦${cost.perCopy.toLocaleString('en-NG')} a copy before binding`}</p>
          <button type="button" disabled={empty || (!session && !problem)} onClick={() => printHtml(html)} className={`${chip(true)} px-8`}>Print</button>
        </div>
      </div>
    </dialog>
  );
}
