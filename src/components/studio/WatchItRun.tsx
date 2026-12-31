'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { plainError, type PyRun } from '@/lib/lab/python-runner';
import { scratchSteps } from '@/lib/lab/scratch-steps';
import { functionJobs } from '@/lib/lab/function-jobs';
import { plainJsError } from '@/lib/lab/js-runner';
import { whyStep } from '@/lib/lab/step-why';
import { RobotStage } from './RobotStage';

const BUTTON = 'min-h-11 rounded-lg border border-border bg-card px-4 text-sm font-semibold text-foreground disabled:opacity-40';

/** Back, Next and Play over a list of steps. */
function Player({ total, at, onAt, pace = 1100, children }: { total: number; at: number; onAt: (at: number) => void; pace?: number; children: ReactNode }) {
  const [playing, setPlaying] = useState(false);
  const last = total - 1;
  useEffect(() => {
    if (!playing) return;
    if (at >= last) { setPlaying(false); return; }
    const timer = setTimeout(() => onAt(at + 1), pace);
    return () => clearTimeout(timer);
  }, [playing, at, last, onAt, pace]);
  return (
    <div className="space-y-3" onKeyDown={(event) => { if ((event.target as HTMLElement).tagName === 'INPUT') return; const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0; if (!by || at + by < 0 || at + by > last) return; event.preventDefault(); setPlaying(false); onAt(at + by); }}>
      {children}
      <div className="sticky bottom-0 z-10 -mx-1 space-y-1 bg-card/95 px-1 py-2 backdrop-blur">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BUTTON} disabled={at <= 0} onClick={() => { setPlaying(false); onAt(at - 1); }}>Back</button>
        <button type="button" className="min-h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-40" disabled={at >= last} onClick={() => { setPlaying(false); onAt(at + 1); }}>Next step</button>
        <button type="button" className={BUTTON} onClick={() => { if (at >= last) onAt(0); setPlaying((now) => !now); }}>{playing ? 'Stop' : at >= last ? 'Watch again' : 'Play'}</button>
        <span className="ml-auto text-sm tabular-nums text-muted-foreground">Step {at + 1} of {total}</span>
      </div>
      <input type="range" min={0} max={last} value={at} aria-label="Go to a step" onChange={(event) => { setPlaying(false); onAt(Number(event.target.value)); }} className="h-6 w-full accent-primary" />
      </div>
    </div>
  );
}

/** ['Ada', 'Tobi'] as its items, so a list can be drawn as boxes in a row. Null for anything else. */
function listItems(value: string): string[] | null {
  if (!/^[[(].*[\])]$/.test(value) || /[[({]/.test(value.slice(1, -1))) return null;
  const items = value.slice(1, -1).match(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|[^,\s]+/g) ?? [];
  return items.length <= 12 ? items : null;
}

/** {'Ada': 12, 'Tobi': 11} as its names and values. Null for anything else. */
function pairs(value: string): Array<[string, string]> | null {
  if (!/^\{.*\}$/.test(value) || /[[({]/.test(value.slice(1, -1))) return null;
  const word = String.raw`'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|[^,:\s]+`;
  const found = [...value.slice(1, -1).matchAll(new RegExp(`(${word})\\s*:\\s*(${word})`, 'g'))].map((one): [string, string] => [one[1], one[2]]);
  return found.length && found.length <= 12 ? found : null;
}

function Remembered({ now, before }: { now: Array<[string, string]>; before?: Array<[string, string]> }) {
  const old = new Map(before);
  if (!now.length) return <p className="text-sm text-muted-foreground">Nothing yet.</p>;
  return (
    <dl className="flex flex-wrap gap-2">
      {now.map(([name, value]) => {
        const fresh = !!before && old.get(name) !== value;
        const items = listItems(value);
        const named = items ? null : pairs(value);
        const wasNamed = new Map(named && fresh ? pairs(old.get(name) ?? '') ?? [] : []);
        const had = items && fresh ? new Set(listItems(old.get(name) ?? '')) : null;
        return (
          <div key={name} className={`min-w-0 max-w-full rounded-lg border px-3 py-2 ${fresh ? 'border-amber-500 bg-amber-500/15' : 'border-border bg-card'}`}>
            <dt className="text-xs font-semibold text-muted-foreground">{name}{fresh && <span className="text-amber-700 dark:text-amber-300"> changed</span>}</dt>
            <dd className="break-all font-mono text-sm font-semibold text-foreground">
              {named ? (
                <ul className="mt-1 space-y-1">{named.map(([key, item]) => (
                  <li key={key} className={`flex items-center gap-2 rounded-md border-2 px-2 py-1 ${fresh && wasNamed.get(key) !== item ? 'border-amber-500 bg-amber-400/30' : 'border-primary/40 bg-primary/10'}`}><span>{key}</span><span aria-hidden className="text-muted-foreground">→</span><span>{item}</span></li>
                ))}</ul>
              ) : !items ? value : !items.length ? <span className="text-muted-foreground">empty list</span> : (
                <ol className="mt-1 flex flex-wrap gap-1.5">{items.map((item, place) => (
                  <li key={place} className="text-center"><span className={`block min-w-10 rounded-md border-2 px-2 py-1.5 ${had && !had.has(item) ? 'border-amber-500 bg-amber-400/30' : 'border-primary/40 bg-primary/10'}`}>{item}</span><span className="text-xs font-normal text-muted-foreground">{place}</span></li>
                ))}</ol>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** The learner's own program, one line at a time: the line, why it did that, what is remembered, what is on the screen. */
export function CodeSteps({ code, run, language = 'python', goals }: { code: string; run: PyRun; language?: string; goals?: ReadonlyArray<readonly [number, number]> }) {
  const [at, setAt] = useState(0);
  const here = useRef<HTMLLIElement>(null);
  const box = useRef<HTMLOListElement>(null);
  const step = run.steps[Math.min(at, run.steps.length - 1)];
  useEffect(() => {
    const line = here.current, list = box.current;
    if (line && list) list.scrollTop = line.offsetTop - list.clientHeight / 2;
  }, [at]);
  if (!step) return null;
  const lines = code.replace(/\n+$/, '').split('\n');
  const why = whyStep(run, Math.min(at, run.steps.length - 1), code, language);
  const jobs = language === 'javascript' ? [] : functionJobs(lines[step.line - 1] ?? '', code);
  // A line that only prints is already explained.
  const tellJobs = jobs.length > 1 || (jobs.length === 1 && jobs[0].name !== 'print');
  const failed = at === run.steps.length - 1 && run.error && run.error.line === step.line;
  return (
    <Player total={run.steps.length} at={at} onAt={setAt} pace={1800}>
      <div className="grid gap-3 lg:grid-cols-2">
        <ol ref={box} className="relative max-h-72 overflow-auto rounded-xl border border-border bg-muted/50 py-2 font-mono text-[13px] leading-6">
          {lines.map((line, index) => (
            <li key={index} ref={index + 1 === step.line ? here : undefined} aria-current={index + 1 === step.line ? 'step' : undefined}
              className={`flex gap-3 whitespace-pre px-3 ${index + 1 === step.line ? (failed ? 'bg-rose-500/20 font-semibold' : 'bg-amber-400/30 font-semibold') : ''}`}>
              <span className="w-6 shrink-0 select-none text-right text-muted-foreground">{index + 1}</span><span>{line || ' '}</span>
            </li>
          ))}
        </ol>
        <div className="space-y-3">
          <div aria-live="polite" className={`rounded-xl border-l-4 px-3 py-2 text-base text-foreground ${failed ? 'border-rose-600 bg-rose-500/10' : 'border-primary bg-primary/5'}`}><p className="text-sm font-bold">Line {step.line}</p>{why.map((words) => <p key={words} className="break-words">{words}</p>)}{failed && run.error && <p>{(language === 'javascript' ? plainJsError : plainError)(run.error).replace(/^Line \d+\. /, '')}</p>}</div>
          {tellJobs && <ol className="space-y-1 text-sm text-foreground">{jobs.map((one, order) => <li key={one.name}>{jobs.length > 1 && `${order + 1}. `}<code className="rounded bg-primary/10 px-1.5 py-0.5 font-mono font-semibold">{one.name}()</code> {one.job}.</li>)}</ol>}
          {!!run.robot?.length && <RobotStage orders={run.robot} goals={goals} upTo={step.did ?? 0} />}
          <div className="space-y-1.5"><p className="text-sm font-semibold text-foreground">It remembers</p><Remembered now={step.vars} before={at > 0 ? run.steps[at - 1].vars : []} /></div>
          {(!run.robot?.length || !!run.out) && <div className="space-y-1.5"><p className="text-sm font-semibold text-foreground">On the screen</p><pre className="max-h-40 min-h-11 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-950 px-3 py-2 font-mono text-[13px] leading-6 text-slate-100">{step.out || ' '}</pre></div>}
        </div>
      </div>
      {run.more && at === run.steps.length - 1 && <p className="text-sm text-muted-foreground">These are the first {run.steps.length} steps. The program went on after this.</p>}
    </Player>
  );
}

/** A small stage that acts out a list of Scratch blocks. The learner still builds it in Scratch. */
export function ScratchStage({ blocks, onWatched }: { blocks: string[]; onWatched?: () => void }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [typed, setTyped] = useState('');
  const asks = blocks.some((line) => /^\s*ask\b/i.test(line));
  const steps = useMemo(() => (open ? scratchSteps(blocks, typed.trim() ? typed.split(',').map((item) => item.trim()) : []) : []), [open, blocks, typed]);
  const step = steps[Math.min(at, steps.length - 1)];
  if (!open || !step) return <button type="button" className="min-h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground" onClick={() => { setAt(0); setOpen(true); onWatched?.(); }}>Watch it run</button>;
  const flat = blocks.flatMap((raw, index) => raw.split('\n').filter((line) => line.trim()).map((line) => ({ line, index })));
  const [x, y] = [240 + step.x, 180 - step.y];
  const left = x > 250;
  return (
    <div className="rounded-xl border border-border bg-card p-3 sm:p-4">
      <Player total={steps.length} at={Math.min(at, steps.length - 1)} onAt={setAt}>
        <div className="grid gap-3 lg:grid-cols-2">
          <ol className="max-h-72 overflow-auto rounded-xl border border-border bg-muted/50 py-2 text-sm leading-7">
            {flat.map(({ line, index }, key) => <li key={key} aria-current={index === step.at ? 'step' : undefined} className={`whitespace-pre-wrap px-3 ${index === step.at ? 'bg-amber-400/30 font-semibold' : ''}`}>{line}</li>)}
          </ol>
          <div className="space-y-2">
            <svg viewBox="0 0 480 360" role="img" aria-label={`The sprite is at x ${step.x}, y ${step.y}${step.say ? ` and says ${step.say}` : ''}`} className="w-full rounded-xl border border-border bg-white">
              <path d="M0 180H480M240 0V360" stroke="#d6dae3" strokeWidth="1" />
              <polyline points={step.trail.map(([a, b]) => `${240 + a},${180 - b}`).join(' ')} fill="none" stroke="#7c93c9" strokeWidth="3" strokeDasharray="2 7" strokeLinecap="round" />
              {step.shown && (
                <g style={{ transform: `translate(${x}px, ${y}px)`, transition: 'transform 500ms ease' }}>
                  <g transform={`rotate(${step.dir - 90}) scale(${step.size / 100})`}>
                    <rect x="-24" y="-19" width="48" height="38" rx="11" fill={step.costume % 2 ? '#2563eb' : '#c2410c'} />
                    <rect x="2" y="-12" width="17" height="24" rx="6" fill="#fff" /><circle cx="12" cy="-5" r="3" fill="#0f172a" /><circle cx="12" cy="5" r="3" fill="#0f172a" />
                    <path d="M26 -7L38 0L26 7Z" fill="#0f172a" />
                  </g>
                </g>
              )}
              {step.say && (
                <foreignObject x={left ? x - 215 : x + 10} y={Math.max(4, y - 92)} width="205" height="70">
                  <div style={{ display: 'flex', height: '100%', alignItems: 'flex-end', justifyContent: left ? 'flex-end' : 'flex-start' }}><span style={{ background: '#fff', color: '#0f172a', border: '2px solid #94a3b8', borderRadius: 14, padding: '5px 11px', font: '600 16px/1.25 system-ui, sans-serif' }}>{step.say}</span></div>
                </foreignObject>
              )}
            </svg>
            {step.note && <p aria-live="polite" className="text-sm text-foreground">{step.note}</p>}
            {step.vars.length > 0 && <Remembered now={step.vars} before={at > 0 ? steps[at - 1]?.vars : []} />}
          </div>
        </div>
      </Player>
      {asks && <label className="mt-3 block text-sm font-semibold text-foreground">Your answer<input value={typed} onChange={(event) => { setTyped(event.target.value); setAt(0); }} placeholder="Type what you would answer" className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 text-base font-normal" /></label>}
    </div>
  );
}
