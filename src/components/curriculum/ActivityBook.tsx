'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TermScheme } from '@/lib/academic/term-scheme';
import { printHtml } from '@/lib/print/print-document';
import type { SessionTerm } from '@/lib/workbook/session-terms';
import { bookCost, bookTerms, buildTermBookHTML, type BookChoice } from '@/lib/workbook/term-book';

const CHIP = 'inline-flex min-h-11 touch-manipulation items-center justify-center rounded-xl border px-4 text-sm font-semibold disabled:opacity-50';
const chip = (on: boolean) => `${CHIP} ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground'}`;
const PAGES: Array<[NonNullable<BookChoice['pages']>, string]> = [['auto', 'Best for this class'], ['one', 'One page'], ['two', 'Two pages']];

/** Make the right book: one class, one course, and the terms and lessons that belong in it. */
export function ActivityBook({ scheme, onClose }: { scheme: TermScheme; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [session, setSession] = useState<{ number: number | null; terms: SessionTerm[]; learners?: number; parents?: string | null; scan?: Record<string, string> } | null>(null);
  const [problem, setProblem] = useState('');
  const [picked, setPicked] = useState<number[] | null>(null);
  const [skip, setSkip] = useState<string[]>([]);
  const [pages, setPages] = useState<NonNullable<BookChoice['pages']>>('auto');
  const [teacher, setTeacher] = useState(false);
  const [sides, setSides] = useState<NonNullable<BookChoice['sides']>>('both');
  const [home, setHome] = useState(false);
  const [copied, setCopied] = useState(false);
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
  // Parents get the learner's book for the part the class is on. Their page lets them choose one side or both.
  const choice = useMemo<BookChoice>(() => (home ? { session: terms, number: now, scan: session?.scan } : { session: terms, number: now, terms: chosen, skip, pages, teacher, sides, scan: session?.scan }), [terms, now, chosen, skip, pages, teacher, sides, session, home]);
  const lessons = useMemo(() => bookTerms(scheme, { ...choice, skip: [] }), [scheme, choice]);
  const empty = !bookTerms(scheme, choice).length;
  const html = useMemo(() => (empty ? '' : buildTermBookHTML(scheme, choice)), [scheme, choice, empty]);
  const cost = bookCost(html, home ? 'both' : sides);
  const copies = teacher ? 0 : session?.learners ?? 0;
  const naira = (amount: number) => `₦${amount.toLocaleString('en-NG')}`;
  const drafts = terms.filter((term) => chosen.includes(term.number) && term.source === 'draft').map((term) => term.label);
  const again = terms.filter((term) => chosen.includes(term.number) && term.repeats).map((term) => term.label);
  const whole = ready.length > 1 && ready.every((number) => chosen.includes(number));
  const toggle = (number: number) => {
    const next = chosen.includes(number) ? chosen.filter((item) => item !== number) : [...chosen, number].sort();
    if (next.length) setPicked(next);
  };
  const link = session?.parents ? `${typeof window === 'undefined' ? '' : window.location.origin}${session.parents}` : '';
  const message = `The ${scheme.courseTitle} activity book for ${scheme.className} is ready. You can print it at home, or send it to a print shop. No password needed: ${link}`;
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); } catch { window.prompt('Copy this link', link); } };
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
            <fieldset>
              <legend className="mb-2 text-base font-bold">Who will print it?</legend>
              <div className="grid gap-2">{([[false, 'We print it', copies ? `${copies} learner${copies === 1 ? '' : 's'}, about ${naira(cost.perCopy * copies)} in all` : 'At school or at a print shop'], [true, 'Parents print it', 'Send one link. They need no password']] as const).map(([on, label, more]) => <button key={label} type="button" aria-pressed={home === on} disabled={on && !session?.parents} onClick={() => setHome(on)} className={`min-h-16 touch-manipulation rounded-xl border-2 px-4 py-2.5 text-left disabled:opacity-50 ${home === on ? 'border-primary bg-primary/10' : 'border-border bg-card'}`}><span className="block text-[15px] font-bold">{home === on ? '✓ ' : ''}{label}</span><span className="block text-sm text-muted-foreground">{more}</span></button>)}</div>
              {home && <p className="mt-3 leading-6">Parents see this book with steps for printing at home or at a print shop. It has no answers in it.</p>}
              {session && !session.parents && <p className="mt-2 text-muted-foreground">Parents can print it after the class plan is published.</p>}
            </fieldset>
            {!home && (
              <fieldset>
                <legend className="mb-2 text-base font-bold">Whose copy?</legend>
                <div className="flex flex-wrap gap-2">{([[false, 'Learners'], [true, 'Teacher, with answers']] as const).map(([on, label]) => <button key={label} type="button" aria-pressed={teacher === on} onClick={() => setTeacher(on)} className={chip(teacher === on)}>{label}</button>)}</div>
              </fieldset>
            )}
            {!home && <p className="text-muted-foreground">On the printer choose A4, black and white, {sides === 'both' ? 'both sides, flip on long edge' : 'one side'}. Bind on the left.</p>}
            {!home && drafts.length > 0 && <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3"><strong>{drafts.join(' and ')} is not released yet.</strong> Topics may still change, so release it before you print for learners.</p>}
            {!home && again.length > 0 && <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3"><strong>{again.join(' and ')} repeats lessons from an earlier part.</strong> Ask the office to release the new topics before you print.</p>}
            {!home && <details className="rounded-xl border border-border px-3">
              <summary className="flex min-h-12 cursor-pointer flex-wrap items-center gap-x-2 font-semibold"><span className="text-primary">Change the book</span><span className="font-normal text-muted-foreground">{chosen.length > 1 ? `${chosen.length} parts` : 'This part'}, {sides === 'both' ? 'both sides' : 'one side'}{skip.length ? `, ${skip.length} left out` : ''}</span></summary>
              <div className="space-y-5 pb-3">
            {terms.length > 0 && (
              <fieldset className="space-y-2">
                <legend className="mb-2 font-semibold">Which parts?</legend>
                <div className="flex flex-wrap gap-2">
                  {terms.map((term) => <button key={term.number} type="button" aria-pressed={chosen.includes(term.number)} disabled={!ready.includes(term.number)} onClick={() => toggle(term.number)} className={chip(chosen.includes(term.number))}>{term.label}</button>)}
                  {ready.length > 1 && <button type="button" aria-pressed={whole} onClick={() => setPicked(whole && now ? [now] : ready)} className={chip(whole)}>{ready.length === 3 ? 'Whole course' : 'All ready parts'}</button>}
                </div>
                {terms.some((term) => !ready.includes(term.number)) && <p className="text-muted-foreground">{terms.filter((term) => !ready.includes(term.number)).map((term) => term.label).join(' and ')}: topics are not released yet.</p>}
              </fieldset>
            )}
            <fieldset>
              <legend className="mb-2 font-semibold">Pages for each lesson</legend>
              <div className="flex flex-wrap gap-2">{PAGES.map(([key, label]) => <button key={key} type="button" aria-pressed={pages === key} onClick={() => setPages(key)} className={chip(pages === key)}>{label}</button>)}</div>
            </fieldset>
            <fieldset>
              <legend className="mb-2 font-semibold">How will it be printed?</legend>
              <div className="flex flex-wrap gap-2">{([['both', 'Both sides of the paper'], ['one', 'One side only']] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={sides === key} onClick={() => setSides(key)} className={chip(sides === key)}>{label}</button>)}</div>
              <p className="mt-2 text-muted-foreground">{sides === 'both' ? 'Choose “print on both sides, flip on long edge” on the printer. Each lesson then opens on two facing pages.' : 'Staple or bind on the left.'} For a print shop, press Print, choose “Save as PDF” and send them that file. Ask for A4, black and white, actual size.</p>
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
            </details>}
          </div>
          <div ref={frame} className="h-[70dvh] bg-muted lg:h-full">
            {html ? <iframe title="Activity book preview" sandbox="" srcDoc={html.replace('</head>', `<style>body{zoom:${zoom.toFixed(3)}}.page{margin-bottom:12px}body{background:#d4d4d4!important}</style></head>`)} className="h-full w-full border-0 bg-white" />
              : <p className="p-10 text-center text-sm">Choose at least one lesson.</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4 text-sm">
          <p>{empty ? 'No lessons chosen' : home ? `${cost.pages} pages on ${cost.sheets} sheets. Parents pay for their own printing.` : `${cost.pages} pages on ${cost.sheets} sheets. About ${naira(cost.perCopy)} a copy${copies ? `, ${naira(cost.perCopy * copies)} for ${copies} learner${copies === 1 ? '' : 's'}` : ''}, before binding.`}</p>
          {home ? <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void copy()} className={chip(false)}>{copied ? 'Link copied' : 'Copy link'}</button><a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className={chip(true)}>Send on WhatsApp</a></div>
            : <button type="button" disabled={empty || (!session && !problem)} onClick={() => printHtml(html)} className={`${chip(true)} px-8`}>{teacher ? 'Print the teacher’s copy' : 'Print the book'}</button>}
        </div>
      </div>
    </dialog>
  );
}
