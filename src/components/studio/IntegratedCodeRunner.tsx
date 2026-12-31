// @refresh reset
'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { ArrowPathIcon, CheckBadgeIcon, DocumentDuplicateIcon, PlayIcon } from '@/lib/icons';
import { plainError, runPython, type PyRun } from '@/lib/lab/python-runner';
import { PythonSteps } from './WatchItRun';
import { RobotStage } from './RobotStage';

const MonacoEditor = dynamic(() => import('@monaco-editor/react'), { ssr: false });

interface IntegratedCodeRunnerProps {
  initialCode?: string;
  value?: string;
  onChange?: (val: string) => void;
  language?: 'python' | 'javascript' | 'html' | 'robotics' | (string & {});
  title?: string;
  readOnly?: boolean;
  height?: string | number;
  onRun?: () => void;
  showHeader?: boolean;
  /** On a wide screen the code and its result stand side by side. */
  split?: boolean;
  /** Something else to write with, such as blocks, in place of the typing editor. */
  editor?: ReactNode;
  /** What the program showed, each time it runs. */
  onOutput?: (words: string) => void;
}

const NAMES: Record<string, string> = { python: 'Python', javascript: 'JavaScript', html: 'Web page', robotics: 'Robot code', css: 'CSS', sql: 'SQL', bash: 'Commands', text: 'Words' };

function runJavaScript(source: string, timeoutMs = 3000): Promise<string> {
  return new Promise((resolve, reject) => {
    const body = `
      self.onmessage = async (event) => {
        const logs = [];
        const later = self.setTimeout.bind(self), stopLater = self.clearTimeout.bind(self), waiting = new Set();
        let broke = null;
        const setTimeout = (job, ms, ...rest) => { const id = later(() => { try { job(...rest); } catch (error) { broke = broke || error; } waiting.delete(id); }, ms); waiting.add(id); return id; };
        const clearTimeout = (id) => { waiting.delete(id); stopLater(id); };
        const show = (...args) => logs.push(args.map((item) => (typeof item === 'object' ? JSON.stringify(item) : String(item))).join(' '));
        const console = { log: show, info: show, warn: show, error: show };
        try {
          const Program = (async () => {}).constructor;
          const done = new Program('console', 'alert', 'setTimeout', 'clearTimeout', event.data)(console, show, setTimeout, clearTimeout);
          self.postMessage({ still: true });
          await done;
          while (waiting.size && !broke) await new Promise((next) => later(next, 20));
          if (broke) throw broke;
          self.postMessage({ ok: true, logs });
        }
        catch (error) { self.postMessage({ ok: false, error: String((error && error.message) || error), logs }); }
      };`;
    const worker = new Worker(URL.createObjectURL(new Blob([body], { type: 'application/javascript' })));
    const stop = () => { clearTimeout(timer); worker.terminate(); };
    const endless = () => { stop(); reject(new Error('This program never stops. Look at the loop. What will make it end?')); };
    let timer = setTimeout(endless, timeoutMs);
    worker.onmessage = ({ data }) => {
      // It is only waiting, for a timer it set itself.
      if (data.still) { clearTimeout(timer); timer = setTimeout(endless, 12_000); return; }
      stop(); if (data.ok) resolve(data.logs.join('\n')); else reject(new Error(data.error)); };
    worker.onerror = () => { stop(); reject(new Error('This code could not be run.')); };
    worker.postMessage(source);
  });
}

type View = 'code' | 'result' | 'steps';

/** Write code, run it, and watch it run line by line. */
export default function IntegratedCodeRunner({
  initialCode = '', value, onChange, language = 'javascript', title = 'Your code', readOnly = false, height = 400, onRun, showHeader = true, split = false, editor, onOutput,
}: IntegratedCodeRunnerProps) {
  const [internalCode, setInternalCode] = useState(initialCode);
  const code = value ?? internalCode;
  const lang = language;
  const robot = lang === 'robotics';
  const isPython = lang === 'python' || robot;
  const runs = isPython || lang === 'javascript' || lang === 'html';
  const [view, setView] = useState<View>('code');
  const [running, setRunning] = useState(false);
  const [python, setPython] = useState<{ run: PyRun; code: string; answers: string[]; seed: number } | null>(null);
  const [words, setWords] = useState<{ text: string; failed?: boolean } | null>(null);
  const [page, setPage] = useState('');
  const [answer, setAnswer] = useState('');
  const [copied, setCopied] = useState(false);
  // The result that stands beside the code on a wide screen.
  const [side, setSide] = useState<'result' | 'steps'>('result');
  const show = (next: View) => { setView(next); if (next !== 'code') setSide(next); };
  const tell = useRef(onOutput);
  useEffect(() => { tell.current = onOutput; }, [onOutput]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // A web page shows itself while it is being written.
  useEffect(() => {
    if (!split || lang !== 'html') return;
    const timer = setTimeout(() => setPage(code), 500);
    return () => clearTimeout(timer);
  }, [split, lang, code]);

  const change = (next: string) => {
    if (onChange) onChange(next); else setInternalCode(next);
    // The old result belongs to the old code.
    setPython(null); setWords(null);
  };

  const runNow = useCallback(async (source: string, answers: string[], seed: number, then?: View) => {
    setRunning(true); setWords(null);
    try {
      if (lang === 'html') setPage(source);
      else if (isPython) {
        const run = await runPython(source, answers, seed);
        if (!alive.current) return;
        setPython({ run, code: source, answers, seed });
        tell.current?.(run.out);
        if (then && run.steps.length && !run.asks) { setView(then); if (then !== 'code') setSide(then); }
      } else {
        const text = await runJavaScript(source);
        if (alive.current) { setWords({ text }); tell.current?.(text); }
      }
    } catch (error) {
      if (alive.current) setWords({ text: error instanceof Error ? error.message : 'This code could not be run.', failed: true });
    } finally {
      if (alive.current) { setRunning(false); onRun?.(); }
    }
  }, [lang, isPython, onRun]);

  const start = (then: View = 'result') => {
    setAnswer(''); setPython(null); show('result');
    void runNow(code, [], Math.floor(Math.random() * 1e6), then === 'steps' ? 'steps' : undefined);
  };
  const reply = () => {
    if (!python) return;
    setAnswer('');
    void runNow(python.code, [...python.answers, answer], python.seed);
  };
  const copy = () => { void navigator.clipboard.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); };

  const canStep = isPython;
  // Beside each other, the code is always there and the tabs belong to the result.
  const beside = split && view === 'code';
  const tab = (key: View, name: string, go: () => void) => (
    <button type="button" role="tab" aria-selected={view === key} onClick={go}
      className={`min-h-11 border-b-2 px-3 text-sm font-semibold ${split && key === 'code' ? 'lg:hidden' : ''} ${beside && key === side ? 'lg:border-primary lg:text-foreground' : ''} ${view === key ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>{name}</button>
  );
  const fill = height === '100%';
  const tall = typeof height === 'number' ? height : 400;

  return (
    <div className={`flex flex-col overflow-hidden rounded-xl border border-border bg-card text-foreground ${fill ? 'h-full' : ''}`}>
      {showHeader && (
        <div className="flex flex-wrap items-center gap-x-1 border-b border-border px-2">
          <div role="tablist" aria-label={title} className="flex">
            {tab('code', editor ? 'Blocks' : 'Code', () => setView('code'))}
            {runs && tab('result', lang === 'html' ? 'Page' : 'Result', () => (python || words || (lang === 'html' && page === code) ? show('result') : start()))}
            {canStep && tab('steps', 'Step by step', () => (python?.run.steps.length && !python.run.asks ? show('steps') : start('steps')))}
          </div>
          <div className="ml-auto flex items-center gap-1 py-1">
            <span className="hidden px-2 text-sm text-muted-foreground sm:inline">{NAMES[lang] ?? lang}</span>
            {!split && <button type="button" onClick={copy} aria-label={copied ? 'Copied' : 'Copy the code'} className="grid h-11 w-11 place-items-center rounded-lg text-muted-foreground hover:text-foreground">{copied ? <CheckBadgeIcon className="h-5 w-5 text-emerald-600" /> : <DocumentDuplicateIcon className="h-5 w-5" />}</button>}
            {runs && (
              <button type="button" onClick={() => start()} disabled={running} className="flex min-h-11 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">
                {running ? <ArrowPathIcon className="h-4 w-4 animate-spin" /> : <PlayIcon className="h-4 w-4" />}{running ? 'Running' : 'Run'}
              </button>
            )}
          </div>
        </div>
      )}

      <div className={split ? 'flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-2 lg:grid-rows-[minmax(0,1fr)]' : 'contents'}>
      {(view === 'code' || split || !showHeader) && (
        <div className={`${fill ? 'min-h-0 flex-1' : ''} ${split ? `${view === 'code' ? '' : 'hidden lg:block'} lg:border-r lg:border-border` : ''}`} style={fill ? undefined : { height: `min(${tall}px, 60vh)` }}>
          {editor ?? <MonacoEditor height="100%" language={lang === 'robotics' ? 'python' : lang === 'text' ? 'plaintext' : lang} theme="vs-dark" value={code} onChange={(next) => change(next ?? '')}
            options={{ readOnly, minimap: { enabled: false }, fontSize: 14, fontFamily: 'JetBrains Mono, Menlo, monospace', padding: { top: 12, bottom: 12 }, scrollBeyondLastLine: false, automaticLayout: true, lineNumbers: 'on', glyphMargin: false, folding: false, lineDecorationsWidth: 6, lineNumbersMinChars: 3, renderLineHighlight: 'line', wordWrap: 'on', scrollbar: { alwaysConsumeMouseWheel: false } }} />}
        </div>
      )}

      {showHeader && (view === 'result' || (beside && side === 'result')) && (
        lang === 'html'
          ? <iframe title="Your web page" sandbox="allow-scripts allow-modals" srcDoc={page} className={`w-full bg-white ${split ? `min-h-0 flex-1 lg:h-full ${beside ? 'hidden lg:block' : ''}` : ''}`} style={split ? undefined : { height: `min(${tall}px, 60vh)` }} />
          : (
            <div className={`space-y-3 p-3 sm:p-4 ${split ? `min-h-0 flex-1 overflow-y-auto ${beside ? 'hidden lg:block' : ''}` : ''}`} aria-live="polite">
              {split && !running && !python && !words && <p className="text-sm text-muted-foreground">Press Run to see what it does.</p>}
              {robot && python && !python.run.error && !running && <RobotStage key={`${python.seed}-${python.answers.length}`} orders={python.run.robot ?? []} />}
              {running && !python && <p className="text-sm text-muted-foreground">{canStep ? 'Getting Python ready. The first time takes a little longer.' : 'Running.'}</p>}
              {(python || words) && !(robot && python && !python.run.out) && (
                <pre className={`max-h-80 min-h-20 overflow-auto whitespace-pre-wrap break-words rounded-lg px-4 py-3 font-mono text-sm leading-6 ${words?.failed ? 'bg-rose-950 text-rose-100' : 'bg-slate-950 text-slate-100'}`}>{(python ? python.run.out : words?.text) || 'It ran, and it shows nothing. Use print() to show something.'}</pre>
              )}
              {python?.run.asks != null && (
                <form onSubmit={(event) => { event.preventDefault(); reply(); }} className="flex flex-wrap items-end gap-2">
                  <label className="min-w-0 flex-1 basis-56 text-sm font-semibold">{python.run.asks.trim() || 'The program is waiting for you to type.'}
                    <input value={answer} onChange={(event) => setAnswer(event.target.value)} autoFocus autoComplete="off" className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 text-base font-normal" />
                  </label>
                  <button type="submit" disabled={running} className="min-h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-60">Enter</button>
                </form>
              )}
              {python?.run.error && (
                <div role="alert" className="rounded-lg border border-rose-600/40 bg-rose-500/10 px-4 py-3 text-sm leading-6">
                  <p className="font-semibold">{plainError(python.run.error)}</p>
                  <button type="button" onClick={() => setView('code')} className={`min-h-11 font-semibold text-primary ${split ? 'lg:hidden' : ''}`}>Go to the code</button>
                </div>
              )}
              {!!python?.run.steps.length && !python.run.asks && <button type="button" onClick={() => show('steps')} className="min-h-11 rounded-lg border border-border px-4 text-sm font-semibold">Watch it step by step</button>}
            </div>
          )
      )}
      {showHeader && (view === 'steps' || (beside && side === 'steps')) && (python ? <div className={`p-3 sm:p-4 ${split ? `min-h-0 flex-1 overflow-y-auto ${beside ? 'hidden lg:block' : ''}` : ''}`}><PythonSteps key={`${python.seed}-${python.answers.length}`} code={python.code} run={python.run} /></div> : split && <p className={`p-4 text-sm text-muted-foreground ${beside ? 'hidden lg:block' : ''}`}>Press Run, then watch it line by line.</p>)}
      </div>
    </div>
  );
}
