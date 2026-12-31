'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LANGUAGE_WORDS, type BuildLanguage, type Question } from '@/lib/lab/build-with-ai';

const FIELD = 'mt-1 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-base text-foreground placeholder:text-muted-foreground/70';
const MAIN = 'min-h-12 w-full rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50';
const CHOICE = 'min-h-11 rounded-lg border px-3 text-left text-sm';

type Build = { id: string; ask: string; code: string; questions: Question[] };
type Recent = { id: string; name: string; ask: string; language: string; words: string | null; checked: string | null; understood: boolean; at: string };
type Start = { staff: boolean; closed: string | null; left: number | null; waiting: Build | null; recent: Recent[] };

export async function call<T>(url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  } catch { throw new Error('Check your internet and try again.'); }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'That did not work. Please try again.');
  return json.data as T;
}

/**
 * Say what you want, read what AI wrote, check it, then change it yourself. A learner's code opens in
 * the editor only after they can read it. A teacher can use the same screen with the whole class.
 */
export function BuildWithAI({ language, code, started, onUse, onClose }: { language: BuildLanguage; code: string; started: boolean; onUse: (code: string) => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [start, setStart] = useState<Start | null>(null);
  const [build, setBuild] = useState<Build | null>(null);
  const [change, setChange] = useState(started);
  const [make, setMake] = useState('');
  const [who, setWho] = useState('');
  const [must, setMust] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => { if (!box.current?.open) box.current?.showModal(); }, []);
  useEffect(() => {
    let here = true;
    call<Start>(`/api/lab/ai?language=${language}`).then((data) => { if (here) { setStart(data); setBuild(data.waiting); } }).catch((error: Error) => { if (here) setNote(error.message); });
    return () => { here = false; };
  }, [language]);

  const ask = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setNote('');
    try {
      const data = await call<{ build: Build; left: number | null }>('/api/lab/ai', { step: 'ask', language, make, who, must, change, code: change ? code : undefined });
      setBuild(data.build);
      setStart((old) => old && { ...old, left: data.left });
    } catch (error) { setNote((error as Error).message); } finally { setBusy(false); }
  };
  const use = (ready: string) => { onUse(ready); box.current?.close(); };

  return (
    <dialog ref={box} aria-labelledby="build-title" onClose={onClose} className="m-auto max-h-[92dvh] w-[min(46rem,96vw)] overflow-y-auto rounded-xl border border-border bg-card p-0 text-foreground backdrop:bg-black/60">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-card px-5 py-3">
        <h2 id="build-title" className="text-lg font-bold">Build with AI</h2>
        <button type="button" onClick={() => box.current?.close()} className="min-h-11 px-2 text-sm font-semibold text-primary">Close</button>
      </div>
      <div className="p-5">
        {!start && <p className="text-sm text-muted-foreground">{note || 'Opening…'}</p>}
        {start?.closed && <p className="text-base">{start.closed}</p>}
        {start && !start.closed && !build && (
          <form onSubmit={(event) => void ask(event)} className="space-y-4">
            {started && (
              <div className="grid grid-cols-2 gap-2">
                {([[true, 'Change my code'], [false, 'Make something new']] as const).map(([value, label]) => <button key={label} type="button" aria-pressed={change === value} onClick={() => setChange(value)} className={`${CHOICE} text-center font-semibold ${change === value ? 'border-primary bg-primary/10 text-primary' : 'border-border'}`}>{label}</button>)}
              </div>
            )}
            <label className="block text-sm font-semibold">{change ? 'What should AI change?' : `What ${LANGUAGE_WORDS[language]} do you want?`}
              <input value={make} onChange={(event) => setMake(event.target.value)} maxLength={300} required className={`${FIELD} font-normal`} placeholder={change ? 'Add a button that starts again' : language === 'robotics' ? 'A robot that draws a star' : 'A quiz about Nigerian states'} />
            </label>
            {!change && <>
              <label className="block text-sm font-semibold">Who is it for?
                <input value={who} onChange={(event) => setWho(event.target.value)} maxLength={100} required className={`${FIELD} font-normal`} placeholder="My class" />
              </label>
              <label className="block text-sm font-semibold">What must it do?
                <textarea value={must} onChange={(event) => setMust(event.target.value)} maxLength={400} required rows={3} className={`${FIELD} font-normal`} placeholder="Show one question at a time and count the score" />
              </label>
            </>}
            {note && <p role="alert" className="text-sm font-semibold text-destructive">{note}</p>}
            <button type="submit" disabled={busy || start.left === 0} className={MAIN}>{busy ? 'AI is writing. It can take a minute…' : start.left === 0 ? 'No asks left today' : 'Ask AI to write it'}</button>
            <p className="text-sm text-muted-foreground">{start.left != null && start.left > 0 && `${start.left} ${start.left === 1 ? 'ask' : 'asks'} left today. `}AI makes mistakes, so you will check its work. Do not type full names, phone numbers or passwords.</p>
          </form>
        )}
        {start?.staff && !build && <Recents rows={start.recent} />}
        {start && build && <ReadIt key={build.id} build={build} language={language} staff={start.staff} onUse={use} onAgain={() => { setBuild(null); setNote(''); }} />}
      </div>
    </dialog>
  );
}

/** One line of code and what it could mean. */
export function LineQuestion({ question, at, of, staff, busy = false, wrong, onPick }: { question: Question; at: number; of: number; staff: boolean; busy?: boolean; wrong: number | null; onPick: (option: number) => void }) {
  return (
    <fieldset disabled={busy} className="space-y-2">
      <legend className="text-base font-semibold">{staff && 'Ask your class. '}What does this line do? <span className="font-normal text-muted-foreground">{at + 1} of {of}</span></legend>
      <code className="block overflow-x-auto rounded-lg bg-primary/10 px-3 py-2 text-sm font-bold">{question.line}</code>
      <div className="grid gap-2">{question.options.map((option, i) => <button key={option} type="button" onClick={() => onPick(i)} className={`${CHOICE} ${wrong === i ? 'border-destructive' : 'border-border hover:border-primary'}`}>{option}</button>)}</div>
      {wrong != null && <p role="alert" className="text-sm font-semibold">Not that one. Read the line again.</p>}
    </fieldset>
  );
}

/** The code, three questions about it, and what the learner found when they tried it. */
function ReadIt({ build, language, staff, onUse, onAgain }: { build: Build; language: BuildLanguage; staff: boolean; onUse: (code: string) => void; onAgain: () => void }) {
  const [picks, setPicks] = useState<number[]>([]);
  const [at, setAt] = useState(0);
  const [wrong, setWrong] = useState<number | null>(null);
  const [words, setWords] = useState('');
  const [checked, setChecked] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const shown = useRef<HTMLSpanElement>(null);
  const question = build.questions[at] as Question | undefined;
  const lines = build.code.split('\n');
  const marked = question ? lines.findIndex((line) => line.trim() === question.line) : -1;
  useEffect(() => { shown.current?.scrollIntoView({ block: 'nearest' }); }, [at]);

  const pick = async (option: number) => {
    const answers = [...picks]; answers[at] = option;
    setBusy(true); setNote('');
    try {
      const { marks } = await call<{ marks: boolean[] }>('/api/lab/ai', { step: 'read', id: build.id, answers });
      if (marks[at]) { setPicks(answers); setWrong(null); setAt(at + 1); } else setWrong(option);
    } catch (error) { setNote((error as Error).message); } finally { setBusy(false); }
  };
  const finish = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setNote('');
    try {
      const done = await call<{ code: string }>('/api/lab/ai', { step: 'read', id: build.id, answers: picks, words, checked });
      onUse(done.code);
    } catch (error) { setNote((error as Error).message); setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <p className="whitespace-pre-line text-sm text-muted-foreground">{build.ask}</p>
      {language === 'html' && <iframe title="What AI made" srcDoc={build.code} sandbox="allow-scripts" className="h-72 w-full rounded-lg border border-border bg-white" />}
      <pre tabIndex={0} aria-label="The code AI wrote" className="max-h-56 overflow-auto rounded-lg border border-border bg-muted/40 py-2 text-xs leading-5">{lines.map((line, i) => <span key={i} ref={i === marked ? shown : undefined} className={`block px-3 ${i === marked ? 'bg-primary/20 font-bold' : ''}`}>{line || ' '}</span>)}</pre>
      {question ? (
        <LineQuestion question={question} at={at} of={build.questions.length} staff={staff} busy={busy} wrong={wrong} onPick={(option) => void pick(option)} />
      ) : (
        <form onSubmit={(event) => void finish(event)} className="space-y-4">
          <p className="text-base font-semibold">{staff ? 'Your class can read it. Now look for a mistake together.' : 'Well read! Now check it.'}</p>
          {!staff && <>
            <label className="block text-sm font-semibold">What does the code do? Use your own words.
              <textarea value={words} onChange={(event) => setWords(event.target.value)} rows={2} maxLength={400} required className={`${FIELD} font-normal`} />
            </label>
            <label className="block text-sm font-semibold">{language === 'html' ? 'Try the page above. Are the facts right? What did you find?' : 'Read it slowly. What could be wrong or missing?'}
              <textarea value={checked} onChange={(event) => setChecked(event.target.value)} rows={2} maxLength={400} required className={`${FIELD} font-normal`} />
            </label>
            <button type="submit" disabled={busy} className={MAIN}>{busy ? 'Saving…' : 'Put it in my editor'}</button>
          </>}
        </form>
      )}
      {note && <p role="alert" className="text-sm font-semibold text-destructive">{note}</p>}
      {staff && <button type="button" onClick={() => onUse(build.code)} className={MAIN}>Put it in the editor</button>}
      <button type="button" disabled={busy} onClick={onAgain} className="min-h-11 text-sm font-semibold text-primary">Ask for something else</button>
    </div>
  );
}

function Recents({ rows }: { rows: Recent[] }) {
  return (
    <section className="mt-6 border-t border-border pt-4">
      <h3 className="text-base font-bold">What your learners asked AI</h3>
      {!rows.length && <p className="mt-1 text-sm text-muted-foreground">Nothing yet. Make one with your class first: choose what to build, ask AI, then read the lines together.</p>}
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <li key={row.id} className="py-3 text-sm">
            <p className="font-semibold">{row.name} <span className="font-normal text-muted-foreground">{new Date(row.at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}</span></p>
            <p className="whitespace-pre-line text-muted-foreground">{row.ask}</p>
            {row.understood ? <><p className="mt-1">What it does: {row.words}</p><p>What they found: {row.checked}</p></> : <p className="mt-1">Has not read the code yet.</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
