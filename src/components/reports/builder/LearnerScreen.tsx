'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeftIcon, ArrowPathIcon, ArrowTrendingUpIcon, ChevronLeftIcon, ChevronRightIcon, EyeIcon, MagnifyingGlassIcon, RocketLaunchIcon, SparklesIcon, StarIcon } from '@/lib/icons';
import { QUICK_MARKS } from '@/lib/reports/class-work';
import { searchPeople } from '@/lib/students/smart-name-match';
import { BOX, GREEN, Initial, LINK, MAIN, PILL, QUIET, SOFT, StateTag, type LearnerRow } from './ResultScreens';

const CARD = 'overflow-hidden rounded-2xl border border-border bg-card shadow-sm';
const HEAD = 'flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border bg-muted/40 px-4 py-2.5';

/** The colour says at a glance how the learner is doing. */
const toneOf = (score: number) => score >= 70 ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
  : score >= 50 ? 'border-sky-500/35 bg-sky-500/15 text-sky-900 dark:text-sky-200'
    : score >= 40 ? 'border-amber-500/40 bg-amber-500/15 text-amber-900 dark:text-amber-200'
      : 'border-rose-500/35 bg-rose-500/15 text-rose-800 dark:text-rose-200';
const DOTS = ['bg-rose-500', 'bg-sky-500', 'bg-violet-500', 'bg-amber-500', 'bg-teal-500'];
const Dot = ({ at }: { at: number }) => <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOTS[at % DOTS.length]}`} />;
/** How much of the mark was earned. Only a picture, so a thumb cannot change a mark. */
const Filled = ({ at, share }: { at: number; share: number }) => <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-muted"><span className={`block h-full rounded-full ${DOTS[at % DOTS.length]}`} style={{ width: `${Math.max(0, Math.min(100, share))}%` }} /></span>;

/** Shows who is open in faint letters. Typing finds anyone else, in this class first. */
function LearnerFind({ name, at, list, others, disabled, onJump, onOther }: {
  name: string;
  at: number;
  list: LearnerRow[];
  others: LearnerRow[];
  disabled: boolean;
  onJump: (at: number) => void;
  onOther: (id: string) => void;
}) {
  const [find, setFind] = useState('');
  const [open, setOpen] = useState(false);
  const words = find.trim();
  const here = (words ? searchPeople(list, words) : list.filter((_, i) => i !== at)).map((row) => ({ row, go: () => onJump(list.indexOf(row)) }));
  const away = words.length >= 2 ? searchPeople(others, words).slice(0, 6).map((row) => ({ row, go: () => onOther(row.id) })) : [];
  const found = [...here, ...away];
  const pick = (go: () => void) => { setFind(''); setOpen(false); go(); };
  return (
    <div data-finding={open} className="relative min-w-0 flex-1" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <MagnifyingGlassIcon aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-primary" />
      <input type="search" aria-label="Find another learner" autoComplete="off" enterKeyHint="go" placeholder={open ? 'Type a name or grade' : name} value={find} disabled={disabled}
        onFocus={() => setOpen(true)}
        onChange={(event) => { setFind(event.target.value); setOpen(true); }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') { setFind(''); setOpen(false); }
          if (event.key === 'Enter' && words && found[0]) { event.preventDefault(); event.currentTarget.blur(); pick(found[0].go); }
        }}
        className={`${BOX} truncate pl-8 pr-9 font-semibold placeholder:font-semibold placeholder:text-muted-foreground`} />
      {at >= 0 && !find && !open && <span aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs font-bold tabular-nums text-muted-foreground">{at + 1}/{list.length}</span>}
      {open && !disabled && (
        <ul className="absolute bottom-full left-1/2 z-50 mb-3 max-h-72 w-[calc(100vw-1.5rem)] -translate-x-1/2 divide-y divide-border overflow-y-auto overscroll-contain rounded-xl border border-border bg-card shadow-lg sm:w-96">
          {found.map(({ row, go }) => (
            <li key={row.id}>
              <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => pick(go)} className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted">
                <span className="min-w-0 flex-1"><span className="block break-words text-sm font-bold">{row.name}</span>{row.note && <span className="block break-words text-sm text-muted-foreground">{row.note}</span>}</span>
                <StateTag state={row.state} />
              </button>
            </li>
          ))}
          {!found.length && <li className="p-3 text-sm text-muted-foreground">No learner has that name.</li>}
        </ul>
      )}
    </div>
  );
}

/** Stays at the top, so the teacher always knows whose result this is and how it stands. */
export function LearnerTop({ name, grade, score, saving, dirty, published, started, onPreview }: {
  name: string;
  grade: string;
  score: string | null;
  saving: boolean;
  dirty: boolean;
  published: boolean;
  /** False until a first draft exists. */
  started: boolean;
  onPreview: () => void;
}) {
  const state = saving ? 'Saving…' : published ? 'Published' : dirty ? 'Not saved' : started ? 'Draft saved' : 'Not started';
  const tone = saving ? 'border-border bg-muted text-foreground' : published ? toneOf(100) : dirty ? toneOf(40) : started ? toneOf(100) : 'border-border bg-muted text-foreground';
  return (
    <header className="sticky top-[var(--app-header-height)] z-30 flex items-center gap-2.5 rounded-2xl border border-border bg-card px-3 py-2 shadow-md md:top-2 md:px-4">
      <Initial name={name} big />
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-base font-bold sm:text-lg">{name}</h1>
        <p className="truncate text-sm text-muted-foreground">{grade || 'No grade yet'}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
        {score && <span className={`${PILL} text-sm tabular-nums ${toneOf(parseInt(score, 10))}`}>{score}</span>}
        <span role="status" className={`${PILL} ${tone}`}>{state}</span>
      </div>
      <button type="button" aria-label="See the report" onClick={onPreview} className={`${QUIET} shrink-0 max-sm:px-3 xl:hidden`}><EyeIcon aria-hidden="true" className="h-5 w-5" /><span className="hidden sm:inline">See it</span></button>
    </header>
  );
}

/** Short names, so three boxes fit side by side on a phone. */
const SHORT: Record<string, string> = { first_test: 'Test 1', second_test: 'Test 2', examination: 'Exam' };

export function goToNextMark(from: HTMLInputElement) {
  const boxes = [...document.querySelectorAll<HTMLInputElement>('input[data-score-input="true"]:not(:disabled)')];
  const next = boxes[boxes.indexOf(from) + 1];
  // After the last one the keyboard closes, so the total and the comments can be seen.
  if (next) next.focus(); else from.blur();
}

/** A swipe to the side opens the next or previous learner. Boxes, sliders and the screen edges are left alone. */
export function SwipeArea({ onPrevious, onNext, className, children }: { onPrevious: (() => void) | null; onNext: (() => void) | null; className?: string; children: ReactNode }) {
  const from = useRef<{ x: number; y: number; at: number } | null>(null);
  return (
    <div className={className}
      onTouchStart={(event) => {
        const { clientX: x, clientY: y } = event.touches[0];
        const free = event.touches.length === 1 && x > 28 && x < window.innerWidth - 28 && !(event.target as HTMLElement).closest('input, textarea, select, [role="dialog"], [data-no-swipe]');
        from.current = free ? { x, y, at: event.timeStamp } : null;
      }}
      onTouchEnd={(event) => {
        const start = from.current;
        from.current = null;
        if (!start || !event.changedTouches[0]) return;
        const side = event.changedTouches[0].clientX - start.x;
        const down = event.changedTouches[0].clientY - start.y;
        if (Math.abs(side) < 70 || Math.abs(side) < Math.abs(down) * 2 || event.timeStamp - start.at > 700) return;
        (side < 0 ? onNext : onPrevious)?.();
      }}
      onTouchCancel={() => { from.current = null; }}>
      {children}
    </div>
  );
}

/** Slide for a quick judgement, or type the exact number. The mark is set when the finger lifts, so scrolling past changes nothing. */
function HabitCard({ row, at, wanted }: { row: HabitRow; at: number; /** The marks are in and this one is not. */ wanted: boolean }) {
  const [sliding, setSliding] = useState<string | null>(null);
  const held = useRef(false);
  const moved = useRef<string | null>(null);
  const shown = sliding ?? row.value;
  const drop = () => { held.current = false; moved.current = null; setSliding(null); };
  return (
    <li className={`rounded-xl border p-3 ${wanted ? 'border-amber-500 bg-amber-500/10' : 'border-border'}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0"><span className="flex items-center gap-2 text-sm font-bold"><Dot at={at} />{row.label}</span>{row.record && <span className="block text-sm text-muted-foreground">{row.record}</span>}</span>
        <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground"><MarkBox label={`${row.label} percent`} value={shown} onChange={row.onValue} />%</span>
      </div>
      <input type="range" aria-label={`${row.label} slider`} aria-valuetext={shown === '' ? 'Not set' : `${shown} percent`} min={0} max={100} step={5} value={shown === '' ? 0 : Number(shown)}
        onPointerDown={() => { held.current = true; }}
        onChange={(event) => { if (held.current) { moved.current = event.target.value; setSliding(event.target.value); } else row.onValue(event.target.value); }}
        onPointerUp={() => { const value = moved.current; drop(); if (value !== null) row.onValue(value); }}
        onPointerCancel={drop}
        className={`block h-11 w-full cursor-pointer touch-pan-y accent-primary ${shown === '' ? 'opacity-60' : ''}`} />
      {wanted && row.quick && !row.marked && (
        <div role="group" aria-label={`Quick mark for ${row.label}`} className="grid grid-cols-3 gap-2">
          {QUICK_MARKS.map(([word, pct]) => <button key={word} type="button" onClick={() => row.onValue(String(pct))} className={`${QUIET} px-2`}>{word}</button>)}
        </div>
      )}
      {row.marked && <button type="button" onClick={() => row.onValue(row.marked!)} className={`${SOFT} min-h-10 px-3`}>Use {row.marked}% from the records</button>}
      {row.onWord && (row.value !== '' || row.word) && (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm"><span className="min-w-0 truncate">{row.word || 'No words yet'}</span><span className="shrink-0 font-semibold text-primary">Change words</span></summary>
          <div className="space-y-2 pt-1">
            <div role="group" aria-label={`Ready words: ${row.label}`} className="flex flex-wrap gap-1.5">
              {row.words?.slice(0, 6).map((word) => <button key={word} type="button" aria-pressed={word === row.word} onClick={() => row.onWord!(word)} className={`min-h-11 rounded-full border px-3 text-sm font-semibold ${word === row.word ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card text-foreground hover:bg-muted'}`}>{word}</button>)}
            </div>
            <input aria-label={`${row.label} words`} placeholder="Or type your own" value={row.word ?? ''} onChange={(event) => row.onWord!(event.target.value)} className={BOX} />
          </div>
        </details>
      )}
    </li>
  );
}

function MarkBox({ label, value, onChange, wide }: { label: string; value: string; onChange: (value: string) => void; wide?: boolean }) {
  return (
    <input data-score-input="true" aria-label={label} inputMode="numeric" enterKeyHint="next" value={value}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => onChange(event.target.value.replace(/\D/g, ''))}
      onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); goToNextMark(event.currentTarget); } }}
      className={`min-h-12 rounded-xl border border-border bg-background text-center font-bold tabular-nums ${wide ? 'w-full min-w-0 text-xl' : 'w-16 text-lg'}`} />
  );
}

export type PaperRow = { key: string; label: string; earned: string; max: number; onEarned: (value: string) => void; onMax: (value: number) => void };
export type HabitRow = { /** Not asked for, such as homework when none was set. It can still be filled. */ optional?: boolean; /** One tap may set it. Attendance comes from the register, so it has none. */ quick?: boolean; key: string; label: string; value: string; onValue: (value: string) => void; /** What the records say, when the box says something else. */ marked?: string | null; record?: string | null; word?: string; words?: string[]; onWord?: (value: string) => void };

/** Tests and exam are typed, because they are exact. Class work is a quick judgement, so it can slide. */
export function LearnerMarks({ papers, habits, total, verdict, splits, onFill, notices, disabled }: {
  papers: PaperRow[];
  habits: HabitRow[];
  total: string | null;
  verdict: string | null;
  splits: Array<{ id: string; label: string; on: boolean; onPick: () => void }>;
  onFill: () => void;
  notices?: ReactNode;
  disabled: boolean;
}) {
  // Asked for only when the main marks have begun, so a new page is not full of warnings.
  const empty = disabled || !total ? [] : [
    ...papers.filter((row) => !row.earned).map((row) => ({ label: SHORT[row.key] ?? row.label, box: `${row.label} mark` })),
    ...habits.filter((row) => row.value === '' && !row.optional).map((row) => ({ label: row.label, box: `${row.label} percent` })),
  ];
  const goTo = (box: string) => {
    const input = document.querySelector<HTMLInputElement>(`input[aria-label="${CSS.escape(box)}"]`);
    input?.scrollIntoView({ block: 'center' });
    input?.focus({ preventScroll: true });
  };
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4">
      {empty.length > 0 && (
        <section aria-label="Still empty" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 sm:px-4">
          <p className="text-sm font-bold">{empty.length === 1 ? 'One box is still empty' : `${empty.length} boxes are still empty`}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {empty.map((one) => <button key={one.box} type="button" onClick={() => goTo(one.box)} className={`${QUIET} px-3`}>{one.label}</button>)}
          </div>
        </section>
      )}
      <section aria-label="Marks" className={CARD}>
        <div className={HEAD}>
          <h2 className="text-base font-bold">Tests and exam</h2>
          <button type="button" onClick={onFill} className={`${SOFT} max-sm:px-3`}><SparklesIcon aria-hidden="true" className="hidden h-4 w-4 sm:block" />Fill from marked work</button>
        </div>
        <div className="space-y-4 p-4">
          {notices}
          <ul className={`grid gap-2 sm:gap-3 ${papers.length > 2 ? 'grid-cols-3' : papers.length === 2 ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {papers.map((row, i) => (
              <li key={row.key} className="min-w-0 space-y-2 rounded-xl border border-border p-2.5 sm:p-3">
                <p className="flex items-center gap-1.5 text-xs font-bold sm:text-sm"><Dot at={i} /><span className="min-w-0 truncate">{SHORT[row.key] ?? row.label}</span></p>
                <MarkBox label={`${row.label} mark`} value={row.earned} onChange={row.onEarned} wide />
                <p className="text-center text-sm text-muted-foreground">out of {row.max}</p>
                <Filled at={i} share={row.max > 0 ? (Number(row.earned) / row.max) * 100 : 0} />
              </li>
            ))}
          </ul>
          <div className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 ${total ? toneOf(parseInt(total, 10)) : 'border-border bg-muted/40'}`}><span><span className="block font-bold">Total</span>{verdict && <span className="block text-sm font-semibold">{verdict}</span>}</span><span className="text-xl font-bold tabular-nums">{total ?? 'No marks yet'}</span></div>
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary">Change how marks are shared</summary>
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap gap-2">
                {splits.map((split) => <button key={split.id} type="button" aria-pressed={split.on} onClick={split.onPick} className={split.on ? MAIN : QUIET}>{split.label}</button>)}
              </div>
              <div className="flex flex-wrap gap-4">
                {papers.map((row) => (
                  <label key={row.key} className="flex items-center gap-2 text-sm">{row.label} out of
                    <input aria-label={`${row.label} maximum marks`} inputMode="numeric" value={String(row.max)} onFocus={(event) => event.currentTarget.select()}
                      onChange={(event) => { const max = Number(event.target.value.replace(/\D/g, '')); if (max > 0) row.onMax(max); }} className="min-h-11 w-16 rounded-xl border border-border bg-background text-center" />
                  </label>
                ))}
              </div>
            </div>
          </details>
        </div>
      </section>

      <section aria-label="Class work" className={CARD}>
        <div className={HEAD}><h2 className="text-base font-bold">Class work and habits</h2><p className="text-sm text-muted-foreground">Slide or type. An empty box stays off the report.</p></div>
        <ul className="grid gap-3 p-4 sm:grid-cols-2">
          {habits.map((row, i) => <HabitCard key={row.key} row={row} at={i} wanted={!disabled && Boolean(total) && row.value === '' && !row.optional} />)}
        </ul>
      </section>
    </fieldset>
  );
}

/** Grows with the words, so a whole comment is always in view. Some phones cannot do this by style alone. */
function CommentArea({ id, value, onValue, placeholder, maxLength }: { id: string; value: string; onValue: (value: string) => void; placeholder: string; maxLength: number }) {
  const area = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const box = area.current;
    if (!box) return;
    const fit = () => { box.style.height = 'auto'; box.style.height = `${box.scrollHeight + 2}px`; };
    fit();
    // Turning the phone, or opening the side card, changes how the words wrap.
    let width = box.clientWidth;
    const watch = new ResizeObserver(() => { if (box.clientWidth !== width) { width = box.clientWidth; fit(); } });
    watch.observe(box);
    return () => watch.disconnect();
  }, [value]);
  return <textarea ref={area} id={id} rows={6} spellCheck autoCapitalize="sentences" maxLength={maxLength} value={value} placeholder={placeholder} onChange={(event) => onValue(event.target.value)}
    className="block min-h-48 w-full resize-none overflow-hidden rounded-xl border border-border bg-background p-3 text-base leading-7 text-foreground" />;
}

export type CommentBox = { key: string; label: string; about: string; hint: string; value: string; onValue: (value: string) => void; quick: Array<{ label: string; text: string }>; /** Things only the teacher has seen. */ seen: Array<{ label: string; text: string }>; ideas: string[]; onQuick: (text: string) => void; onIdea: (text: string) => void; onClear: () => void; onWrite: () => void };

export function LearnerComments({ boxes, limit, max, writing, canWrite, onWrite, onQuickComments, undo, undoWords, disabled }: {
  boxes: CommentBox[];
  limit: number;
  max: number;
  writing: boolean;
  /** Words need marks to be about. */
  canWrite: boolean;
  onWrite: () => void;
  /** Ready-made words at once, with no internet writer. */
  onQuickComments: () => void;
  undo: (() => void) | null;
  undoWords: string | null;
  disabled: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <section aria-label="Comments" className={CARD}>
        <div className={HEAD}>
          <h2 className="text-base font-bold">Comments</h2>
          <span className="flex gap-2">
            <button type="button" disabled={writing || !canWrite} onClick={onQuickComments} className={`${QUIET} max-sm:px-3`}>Quick comments</button>
            <button type="button" disabled={writing || !canWrite} onClick={onWrite} className={MAIN}><SparklesIcon aria-hidden="true" className="hidden h-4 w-4 sm:block" />{writing ? 'Writing…' : 'Write both'}</button>
          </span>
        </div>
        <div className="space-y-4 p-1.5 sm:p-4">
          {undo && <p role="status" className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 text-sm"><span className="py-2">{undoWords}</span><button type="button" onClick={undo} className={LINK}>Undo</button></p>}
          <p className="px-1 text-sm text-muted-foreground">{canWrite ? 'Written from the marks, the course and the topics taught. Add what you have seen yourself.' : 'Add a mark first. Then comments can be written for you.'}</p>
          {boxes.map((box, i) => (
            <div key={box.key} className={`space-y-3 rounded-xl border border-l-4 border-border p-2.5 sm:p-4 ${i === 0 ? 'border-l-emerald-600' : 'border-l-amber-500'}`}>
              <div className="flex items-start justify-between gap-2">
                <label htmlFor={`comment-${box.key}`} className="flex items-center gap-2 font-bold">
                  <span aria-hidden="true" className={`hidden h-8 w-8 shrink-0 items-center sm:inline-flex justify-center rounded-full ${i === 0 ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200' : 'bg-amber-500/15 text-amber-900 dark:text-amber-200'}`}>{i === 0 ? <StarIcon className="h-4 w-4" /> : <ArrowTrendingUpIcon className="h-4 w-4" />}</span>
                  <span><span className="flex flex-wrap items-center gap-x-2">{box.label}<span className={`${PILL} ${box.value.trim() ? toneOf(100) : toneOf(40)}`}>{box.value.trim() ? 'Written' : 'Needed'}</span></span><span className="block text-sm font-normal text-muted-foreground">{box.about}</span></span>
                </label>
                <button type="button" aria-label={`Write for me: ${box.label}`} disabled={writing || !canWrite} onClick={box.onWrite} className={`${SOFT} shrink-0 max-sm:px-3`}><SparklesIcon aria-hidden="true" className="h-4 w-4" />Write<span className="-ml-1 hidden sm:inline">for me</span></button>
              </div>
              <CommentArea id={`comment-${box.key}`} maxLength={Math.max(max, box.value.length)} value={box.value} placeholder={box.hint} onValue={box.onValue} />
              {box.value && (
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className={box.value.length > limit ? 'text-amber-900 dark:text-amber-200' : 'text-muted-foreground'}>{box.value.length > limit ? 'A little long. It will print smaller.' : 'Fits on the report.'}</span>
                  <button type="button" aria-label={`Clear: ${box.label}`} onClick={box.onClear} className={LINK}>Clear</button>
                </div>
              )}
              {([['From the marks', box.quick], ['What you have seen', box.seen]] as const).map(([title, words]) => words.length > 0 && (
                <div key={title} role="group" aria-label={`${title}: ${box.label}`}>
                  <p className="mb-1.5 text-sm font-semibold text-muted-foreground">{title}</p>
                  <div className="flex flex-wrap gap-2">
                    {words.map(({ label, text }) => {
                      const used = box.value.includes(text);
                      return <button key={label} type="button" aria-pressed={used} title={text} onClick={() => box.onQuick(text)} className={`min-h-11 rounded-full border px-3 text-sm font-semibold sm:px-3.5 ${used ? i === 0 ? toneOf(100) : toneOf(40) : 'border-border bg-card text-foreground hover:bg-muted'}`}><span aria-hidden="true">{used ? '✓ ' : '+ '}</span>{label}</button>;
                    })}
                  </div>
                </div>
              ))}
              {box.ideas.length > 0 && (
                <details>
                  <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary">Other ways to say it ({box.ideas.length})</summary>
                  <ul className="space-y-2">
                    {box.ideas.map((idea) => <li key={idea}><button type="button" onClick={() => box.onIdea(idea)} className="flex min-h-11 w-full gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2.5 text-left text-sm leading-6 hover:border-primary/40 hover:bg-primary/5"><span aria-hidden="true" className="font-bold text-primary">{box.value === idea ? '✓' : '+'}</span>{idea}</button></li>)}
                  </ul>
                </details>
              )}
            </div>
          ))}
        </div>
      </section>
    </fieldset>
  );
}

const ASIDE = 'max-md:group-has-data-[finding=true]/bar:hidden';
/** One row in reach of the thumb: back, find a learner, publish, next. */
export function LearnerBar({ name, at, list, others, back, onBack, onJump, onOther, issue, empty, writing, message, last, busy, publishing, published, onSave, onPublish }: {
  name: string;
  at: number;
  list: LearnerRow[];
  others: LearnerRow[];
  back: string;
  onBack: () => void;
  onJump: (at: number) => void;
  onOther: (id: string) => void;
  issue: string | null;
  /** Tests or exam with no mark. The result can still go out, but nobody should be surprised. */
  empty?: string[];
  /** Comments are being written now. */
  writing?: boolean;
  message: { words: string; bad: boolean } | null;
  last: boolean;
  busy: boolean;
  publishing: boolean;
  published: boolean;
  onSave: () => void;
  onPublish: () => void;
}) {
  // The app menu steps aside while a result is open, so only this bar is under the thumb.
  useEffect(() => {
    document.documentElement.dataset.ownBar = '1';
    return () => { delete document.documentElement.dataset.ownBar; };
  }, []);
  const icon = 'inline-flex min-h-11 w-10 shrink-0 items-center justify-center gap-2 sm:w-11 rounded-xl border border-border bg-card text-sm font-bold hover:bg-muted disabled:opacity-40 ' + ASIDE;
  const saveName = published ? (last ? 'Finish' : 'Next learner') : last ? 'Save and finish' : 'Save and next';
  const publishName = publishing ? 'Publishing…' : last ? 'Publish' : 'Publish and next';
  return (
    <div className="fixed inset-x-0 bottom-0 z-[55] border-t border-border bg-card px-2 pb-[calc(0.5rem+var(--safe-area-bottom))] pt-2 shadow-lg md:sticky md:bottom-3 md:pb-2 md:rounded-2xl md:border md:px-3">
      <p role={message?.bad ? 'alert' : 'status'} className={`px-1 pb-1.5 text-sm ${message?.bad ? 'font-semibold text-rose-700 dark:text-rose-300' : message ? 'font-semibold text-emerald-800 dark:text-emerald-300' : 'text-muted-foreground'}`}>
        {message?.words ?? (published ? 'This result is published.' : writing && issue ? 'Writing the comments…' : issue ? `Before you publish: ${issue}` : empty?.length ? `Ready, but ${empty.map((label) => label.replace(/^First Test$/, 'Test 1').replace(/^Second Test$/, 'Test 2')).join(' and ')} ${empty.length === 1 ? 'is' : 'are'} empty.` : 'Ready to publish.')}
      </p>
      {/* On a phone the search takes the whole row while it is in use, and gives it back after. */}
      <div className="group/bar flex items-center gap-1 sm:gap-2">
        <button type="button" aria-label={`Back to ${back}`} disabled={busy} onClick={onBack} className={`${icon} md:w-auto md:max-w-52 md:px-3`}><ArrowLeftIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-primary" /><span className="hidden truncate md:inline">{back}</span></button>
        <button type="button" aria-label="Previous learner" disabled={busy || at <= 0} onClick={() => onJump(at - 1)} className={icon}><ChevronLeftIcon aria-hidden="true" className="h-5 w-5" /></button>
        <LearnerFind name={name} at={at} list={list} others={others} disabled={busy} onJump={onJump} onOther={onOther} />
        <button type="button" aria-label="Next learner" disabled={busy || at < 0 || at >= list.length - 1} onClick={() => onJump(at + 1)} className={`${icon} max-md:hidden`}><ChevronRightIcon aria-hidden="true" className="h-5 w-5" /></button>
        {!published && <button type="button" aria-label={publishName} title={publishName} disabled={busy || Boolean(issue)} onClick={onPublish} className={`${GREEN} ${ASIDE} shrink-0 whitespace-nowrap max-md:px-2.5`}>{publishing ? <ArrowPathIcon aria-hidden="true" className="h-5 w-5 animate-spin" /> : <RocketLaunchIcon aria-hidden="true" className="hidden h-5 w-5 md:block" />}<span className="md:hidden">Publish</span><span className="hidden md:inline">{publishName}</span></button>}
        <button type="button" aria-label={saveName} title={`${saveName} (Ctrl and Enter)`} disabled={busy} onClick={onSave} className={`${MAIN} ${ASIDE} shrink-0 whitespace-nowrap max-md:px-3`}>{last ? <span className="md:hidden">Finish</span> : null}<span className="hidden md:inline">{saveName}</span><ChevronRightIcon aria-hidden="true" className={`h-5 w-5 md:h-4 md:w-4 ${last ? 'max-md:hidden' : ''}`} /></button>
      </div>
    </div>
  );
}
