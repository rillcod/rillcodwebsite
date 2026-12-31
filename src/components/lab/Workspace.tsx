'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BuildWithAI } from '@/components/lab/BuildWithAI';
import { CodeHelp } from '@/components/lab/CodeHelp';
import { SiteSwitch } from '@/components/lab/SiteSwitch';
import IntegratedCodeRunner from '@/components/studio/IntegratedCodeRunner';
import { ScratchBuilder } from '@/components/studio/ScratchBuilder';
import { useAuth } from '@/contexts/auth-context';
import { isBuildLanguage, questionsFor } from '@/lib/lab/build-with-ai';
import { handInText, languageName, PLAY_LANGUAGES, type PlayLanguage } from '@/lib/lab/work';
import { createClient } from '@/lib/supabase/client';
import type { Saved } from './PlaygroundHome';

const BlocklyEditor = dynamic(() => import('@/components/studio/BlocklyEditor'), { ssr: false });

export type Open = { key: string; id: string | null; language: PlayLanguage; title: string; code: string; xml: string | null; start: string; lessonId: string | null; assignmentId: string | null; owner: string | null };
export type Task = { id: string; title: string; description?: string | null; instructions?: string | null; due_date?: string | null; max_points?: number | null; work: { status?: string | null; grade?: number | null; feedback?: string | null } | null };
type State = 'new' | 'waiting' | 'saving' | 'saved' | 'problem';

const PIECES = [
  ['Heading and words', '<h2>My heading</h2>\n<p>Write your words here.</p>'],
  ['Button that answers', '<button onclick="this.textContent=\'Thank you!\'" style="padding:.8rem 1.4rem;border:0;border-radius:.75rem;background:#166534;color:white;font-size:1rem">Press me</button>'],
  ['List', '<ul>\n  <li>First</li>\n  <li>Second</li>\n  <li>Third</li>\n</ul>'],
  ['Link', '<a href="https://www.rillcod.com">Visit Rillcod</a>'],
  ['Link to our film', '<a href="https://youtu.be/PUT-YOUR-FILM-HERE" style="display:inline-block;background:#111827;color:white;padding:1rem 1.5rem;border-radius:.75rem;font-weight:bold;text-decoration:none">▶ Watch our film</a>'],
  ['Two boxes side by side', '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:1rem">\n  <div style="background:#e0f2fe;padding:1rem;border-radius:1rem">Box 1</div>\n  <div style="background:#dcfce7;padding:1rem;border-radius:1rem">Box 2</div>\n</div>'],
] as const;
const ORDERS = [['Go forward', 'robot.forward(50)'], ['Go back', 'robot.backward(50)'], ['Turn right', 'robot.turnRight(90)'], ['Turn left', 'robot.turnLeft(90)'], ['Pen up', 'robot.penUp()'], ['Pen down', 'robot.penDown()'], ['Change colour', 'robot.setColor("red")']] as const;
const PLAIN = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-3 text-sm font-semibold hover:border-primary disabled:opacity-50';
const ITEM = 'flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-semibold hover:bg-muted';

/** Pieces of a page go before the end of the body, so the page stays whole. */
const addTo = (code: string, piece: string, language: string) => {
  const end = language === 'html' ? code.toLowerCase().lastIndexOf('</body>') : -1;
  return end >= 0 ? `${code.slice(0, end)}${piece}\n${code.slice(end)}` : `${code.replace(/\n*$/, '')}\n${piece}\n`;
};

/** A small menu that closes when something in it is pressed or the finger lands elsewhere. */
function Menu({ label, children }: { label: string; children: React.ReactNode }) {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const away = (event: Event) => { if (box.current?.open && !box.current.contains(event.target as Node)) box.current.open = false; };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && box.current) box.current.open = false; };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', escape); };
  }, []);
  return (
    <details ref={box} className="relative">
      <summary className={`${PLAIN} cursor-pointer list-none`}>{label}</summary>
      <div className="absolute right-0 z-30 mt-1 max-h-[60dvh] w-64 max-w-[80vw] overflow-y-auto rounded-xl border border-border bg-card p-1.5 shadow-xl" onClick={(event) => { if ((event.target as HTMLElement).closest('[data-close]') && box.current) box.current.open = false; }}>{children}</div>
    </details>
  );
}

export function Workspace({ open, task, staff, onLeave, onSaved, onDeleted }: { open: Open; task: Task | null; staff: boolean; onLeave: () => void; onSaved: (work: Saved) => void; onDeleted: (id: string) => void }) {
  const { profile } = useAuth();
  const [work, setWork] = useState(open);
  const [state, setState] = useState<State>(open.id ? 'saved' : 'new');
  const [blocks, setBlocks] = useState(!!open.xml);
  const [ai, setAi] = useState(false);
  const [help, setHelp] = useState<'hint' | 'hand-in' | null>(null);
  // The code whose questions were answered, so the same work is never asked about twice.
  const read = useRef<{ code: string; says: string } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [handed, setHanded] = useState(task?.work ?? null);
  const output = useRef('');
  const mayEdit = !work.owner;

  // Saving happens by itself. One save at a time; the newest words always win.
  const latest = useRef(work);
  const kept = useRef({ title: open.title, code: open.id ? open.code : open.start, xml: open.xml });
  const saving = useRef(false);
  const told = useRef(onSaved);
  useEffect(() => { told.current = onSaved; }, [onSaved]);
  const alive = useRef(true);
  const changed = (now: Open) => now.code !== kept.current.code || (!!now.id && (now.title !== kept.current.title || now.xml !== kept.current.xml));

  const save = useCallback(async (): Promise<boolean> => {
    if (saving.current) return true;
    saving.current = true;
    let good = true;
    try {
      while (!latest.current.owner && changed(latest.current)) {
        const now = latest.current;
        if (alive.current) setState('saving');
        const body = { title: now.title.trim() || `My ${languageName(now.language)}`, code: now.code, blocks_xml: now.xml, ...(now.id ? {} : { language: now.language, lesson_id: now.lessonId ?? undefined, assignment_id: now.assignmentId ?? undefined }) };
        const res = await fetch(now.id ? `/api/lab/projects/${now.id}` : '/api/lab/projects', { method: now.id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.data?.id) throw new Error(json.error);
        kept.current = { title: now.title, code: now.code, xml: now.xml };
        latest.current = { ...latest.current, id: json.data.id };
        if (alive.current) setWork((old) => ({ ...old, id: json.data.id }));
        told.current(json.data);
      }
      if (alive.current && latest.current.id) setState('saved');
    } catch (error) {
      good = false;
      if (alive.current) { setState('problem'); if (error instanceof Error && /too big/.test(error.message)) setNote(error.message); }
    } finally { saving.current = false; }
    return good;
  }, []);

  const change = (next: Partial<Open>) => {
    latest.current = { ...latest.current, ...next };
    setWork(latest.current);
    if (mayEdit && changed(latest.current)) setState('waiting');
  };
  useEffect(() => {
    if (state !== 'waiting') return;
    const timer = setTimeout(() => void save(), 2000);
    return () => clearTimeout(timer);
  }, [state, work.code, work.title, work.xml, save]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; void save(); }; }, [save]);
  useEffect(() => {
    if (state === 'saved' || state === 'new') return;
    const stay = (event: BeforeUnloadEvent) => { void save(); event.preventDefault(); };
    window.addEventListener('beforeunload', stay);
    return () => window.removeEventListener('beforeunload', stay);
  }, [state, save]);

  const leave = async () => { if (await save() || confirm('Your last change is not saved yet. Leave without it?')) onLeave(); };
  const insert = (piece: string) => change({ code: addTo(latest.current.code, piece, work.language) });
  const addPicture = async (file: File) => {
    setNote('Adding your picture…');
    const body = new FormData(); body.append('file', file);
    try {
      const res = await fetch('/api/lab/pictures', { method: 'POST', body });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      insert(`<img src="${window.location.origin}${json.data.url}" alt="Say what is in the picture" style="max-width:100%;border-radius:1rem">`);
      setNote('Your picture is on the page.');
    } catch (error) { setNote(error instanceof Error && error.message ? error.message : 'The picture was not added. Please try again.'); }
  };
  const download = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([work.code], { type: 'text/plain;charset=utf-8' }));
    link.download = `${work.title.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'my-work'}.${PLAY_LANGUAGES.find((one) => one.id === work.language)!.file}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  };
  const copy = () => navigator.clipboard.writeText(work.code).then(() => setNote('Copied.'), () => setNote('It was not copied. Please select the words and copy them.'));
  const vault = async () => {
    const { error } = await (createClient() as any).from('vault_items').insert([{ user_id: profile?.id, title: work.title, code: work.code, language: work.language, tags: [work.language, 'playground'], created_at: new Date().toISOString() }]);
    setNote(error ? 'It was not kept. Please try again.' : 'A copy is in your Code Vault.');
  };
  const remove = async () => {
    if (!work.id || !confirm(`Delete “${work.title}”? It cannot be brought back.`)) return;
    const res = await fetch(`/api/lab/projects/${work.id}`, { method: 'DELETE' }).catch(() => null);
    if (!res?.ok) { setNote('It was not deleted. Please try again.'); return; }
    kept.current = { title: latest.current.title, code: latest.current.code, xml: latest.current.xml };
    onDeleted(work.id);
  };
  const handIn = async () => {
    if (!task) return;
    const code = latest.current.code;
    if (read.current?.code !== code && isBuildLanguage(work.language) && questionsFor(code, work.language, task.id).length) { setHelp('hand-in'); return; }
    setBusy(true); setNote('');
    try {
      await save();
      const res = await fetch(`/api/assignments/${task.id}/submit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ portal_user_id: profile?.id, submission_text: handInText(code, output.current, read.current?.code === code ? read.current.says : '') }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error);
      setHanded(json.data ?? { status: 'submitted' });
      setNote('Handed in. Your teacher will read it.');
    } catch (error) { setNote(error instanceof Error && error.message ? error.message : 'It was not handed in. Please try again.'); } finally { setBusy(false); }
  };

  const marked = handed?.status === 'graded';
  const typing = work.language !== 'scratch';
  const says = { new: '', waiting: 'Not saved yet', saving: 'Saving…', saved: 'Saved', problem: 'Not saved' }[state];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2">
        <button type="button" onClick={() => void leave()} className="min-h-11 px-1 text-sm font-semibold text-primary">Back</button>
        {mayEdit ? <input aria-label="Name of this work" value={work.title} maxLength={90} onChange={(event) => change({ title: event.target.value })} className="min-h-11 min-w-0 flex-1 basis-32 rounded-lg border border-transparent bg-transparent px-2 text-base font-bold outline-none hover:border-border focus:border-primary" />
          : <p className="min-w-0 flex-1 break-words px-2 text-base font-bold">{work.title}<span className="block text-sm font-normal text-muted-foreground">Made by {work.owner}. What you try here is not saved.</span></p>}
        <span role="status" className={`text-sm ${state === 'problem' ? 'font-semibold text-destructive' : 'text-muted-foreground'}`}>{mayEdit ? says : ''}{state === 'problem' && <button type="button" onClick={() => void save()} className="ml-2 min-h-11 text-primary">Try again</button>}</span>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          {typing && isBuildLanguage(work.language) && (staff || profile?.role === 'student') && mayEdit && work.code.trim() && <button type="button" onClick={() => setHelp('hint')} className={PLAIN}>Hint</button>}
          {typing && isBuildLanguage(work.language) && !task && !blocks && (staff || profile?.role === 'student') && mayEdit && <button type="button" onClick={() => setAi(true)} className={PLAIN}>Build with AI</button>}
          {(work.language === 'python' || work.language === 'javascript') && mayEdit && <button type="button" onClick={() => { if (!blocks && !work.xml && work.code.trim() && work.code !== work.start && !confirm('Blocks begin empty. Your typed code will be replaced when you add a block. Go on?')) return; if (blocks) change({ xml: null }); setBlocks(!blocks); }} className={PLAIN}>{blocks ? 'Type the code' : 'Use blocks'}</button>}
          {(work.language === 'html' || work.language === 'robotics') && mayEdit && (
            <Menu label="Add">
              {work.language === 'html' && <label data-close className={`${ITEM} cursor-pointer`}>A picture<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void addPicture(file); }} /></label>}
              {(work.language === 'html' ? PIECES : ORDERS).map(([name, piece]) => <button key={name} type="button" data-close className={ITEM} onClick={() => insert(piece)}>{name}</button>)}
            </Menu>
          )}
          <Menu label="More">
            <button type="button" data-close className={ITEM} onClick={download}>Download the file</button>
            <button type="button" data-close className={ITEM} onClick={() => void copy()}>Copy the code</button>
            {profile?.role === 'student' && <button type="button" data-close className={ITEM} onClick={() => void vault()}>Keep a copy in my Code Vault</button>}
            {work.language === 'html' && work.id && <div className="border-t border-border px-3 py-1"><SiteSwitch projectId={work.id} staff={staff} /></div>}
            {mayEdit && work.id && <button type="button" data-close className={`${ITEM} text-destructive`} onClick={() => void remove()}>Delete this work</button>}
          </Menu>
          {task && !staff && !marked && <button type="button" disabled={busy || !work.code.trim()} onClick={() => void handIn()} className="min-h-11 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50">{busy ? 'Handing in…' : handed?.status === 'submitted' ? 'Hand in again' : 'Hand in'}</button>}
        </div>
      </div>
      {task && (
        <details className="border-b border-border bg-amber-500/10 px-4 py-1 text-sm" open={!open.id && !handed}>
          <summary className="min-h-11 cursor-pointer py-2.5 font-semibold">{marked ? `Marked: ${handed?.grade ?? 0} out of ${task.max_points || 100}` : handed ? 'Handed in' : 'Home practice'}: {task.title}</summary>
          <div className="max-h-48 space-y-2 overflow-y-auto pb-3">
            {[task.description, task.instructions].filter(Boolean).map((words) => <p key={words} className="whitespace-pre-wrap break-words">{words}</p>)}
            {handed?.feedback && <p><strong>Your teacher says:</strong> {handed.feedback}</p>}
            <Link href={`/dashboard/assignments/${task.id}`} className="inline-flex min-h-11 items-center font-semibold text-primary">Open the full page</Link>
          </div>
        </details>
      )}
      {note && <p role="status" className="flex items-center justify-between gap-3 border-b border-border bg-muted/50 px-4 text-sm">{note}<button type="button" onClick={() => setNote('')} className="min-h-11 font-semibold text-primary">Close</button></p>}
      <div className="min-h-0 flex-1">
        {typing ? (
          <IntegratedCodeRunner split height="100%" language={work.language} title={work.title} value={work.code} onChange={(code) => change({ code })} onOutput={(words) => { output.current = words; }}
            editor={blocks ? <BlocklyEditor xml={work.xml ?? undefined} language={work.language} onChange={(xml: string, code: string) => { if (code.trim() || latest.current.xml) change({ xml, code }); }} /> : undefined} />
        ) : <ScratchBuilder code={work.code} onChange={(code) => change({ code })} />}
      </div>
      {help && isBuildLanguage(work.language) && (
        <CodeHelp why={help} language={work.language} code={latest.current.code} output={output.current} about={[task?.title ?? work.title, task?.instructions ?? task?.description].filter(Boolean).join('. ')} seed={task?.id ?? work.key} staff={staff}
          onRead={(says) => { read.current = { code: latest.current.code, says }; if (help === 'hand-in') { setHelp(null); void handIn(); } }} onClose={() => setHelp(null)} />
      )}
      {ai && isBuildLanguage(work.language) && <BuildWithAI language={work.language} code={work.code} started={!!work.code.trim() && work.code !== work.start} onUse={(code) => { change({ code }); setNote(staff ? 'The code is in the editor.' : 'It is in your editor. Now change one thing yourself.'); }} onClose={() => setAi(false)} />}
    </div>
  );
}
