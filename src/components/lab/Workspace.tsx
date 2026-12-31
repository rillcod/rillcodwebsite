'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BuildWithAI } from '@/components/lab/BuildWithAI';
import { CodeHelp } from '@/components/lab/CodeHelp';
import { Guide } from '@/components/lab/Guide';
import { ideaOf, LAB_EXAMPLES, type Idea } from '@/data/lab-examples';
import { addPiece } from '@/lib/lab/page-edit';
import { MoreMenu } from '@/components/ui/MoreMenu';
import { SiteSwitch } from '@/components/lab/SiteSwitch';
import IntegratedCodeRunner from '@/components/studio/IntegratedCodeRunner';
import { ScratchBuilder } from '@/components/studio/ScratchBuilder';
import { useAuth } from '@/contexts/auth-context';
import { isBuildLanguage, questionsFor } from '@/lib/lab/build-with-ai';
import { handInText, languageName, PLAY_LANGUAGES, type PlayLanguage } from '@/lib/lab/work';
import { createClient } from '@/lib/supabase/client';
import type { Saved } from './PlaygroundHome';

const BlocklyEditor = dynamic(() => import('@/components/studio/BlocklyEditor'), { ssr: false });

export type Open = { key: string; id: string | null; language: PlayLanguage; title: string; code: string; xml: string | null; start: string; lessonId: string | null; assignmentId: string | null; owner: string | null; /** The idea it began from. */ idea?: string | null };
export type Task = { id: string; title: string; description?: string | null; instructions?: string | null; due_date?: string | null; max_points?: number | null; work: { status?: string | null; grade?: number | null; feedback?: string | null } | null };
type State = 'new' | 'waiting' | 'saving' | 'saved' | 'problem';

const PIECES = [
  ['Heading and words', '<h2>My heading</h2>\n<p>Write your words here.</p>'],
  ['Button that answers', '<button onclick="this.textContent=\'Thank you!\'" style="padding:.8rem 1.4rem;border:0;border-radius:.75rem;background:#166534;color:white;font-size:1rem">Press me</button>'],
  ['List', '<ul>\n  <li>First</li>\n  <li>Second</li>\n  <li>Third</li>\n</ul>'],
  ['Link', '<a href="https://www.rillcod.com">Visit Rillcod</a>'],
  ['Link to our film', '<a href="https://youtu.be/PUT-YOUR-FILM-HERE" style="display:inline-block;background:#111827;color:white;padding:1rem 1.5rem;border-radius:.75rem;font-weight:bold;text-decoration:none">▶ Watch our film</a>'],
  ['Box to type in', '<label>Your name <input placeholder="Ada" style="padding:.7rem;font-size:1rem;border:2px solid #cbd5e1;border-radius:.75rem"></label>'],
  ['Table', '<table style="width:100%;border-collapse:collapse">\n  <tr><th style="border:1px solid #cbd5e1;padding:.6rem">Day</th><th style="border:1px solid #cbd5e1;padding:.6rem">What we do</th></tr>\n  <tr><td style="border:1px solid #cbd5e1;padding:.6rem">Monday</td><td style="border:1px solid #cbd5e1;padding:.6rem">Coding</td></tr>\n</table>'],
  ['Coloured band', '<section style="background:#1d4ed8;color:white;padding:2rem 1rem;border-radius:1rem;text-align:center">\n  <h2>Big news</h2>\n  <p>Say it here.</p>\n</section>'],
  ['Two boxes side by side', '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:1rem">\n  <div style="background:#e0f2fe;padding:1rem;border-radius:1rem">Box 1</div>\n  <div style="background:#dcfce7;padding:1rem;border-radius:1rem">Box 2</div>\n</div>'],
] as const;
const ORDERS = [['Go forward', 'robot.forward(50)'], ['Go back', 'robot.backward(50)'], ['Turn right', 'robot.turnRight(90)'], ['Turn left', 'robot.turnLeft(90)'], ['Pen up', 'robot.penUp()'], ['Pen down', 'robot.penDown()'], ['Change colour', 'robot.setColor("red")'], ['Thicker line', 'robot.setWidth(8)'], ['Draw a dot', 'robot.dot(20)'], ['Say something', 'robot.say("Hello")'], ['Do it 4 times', 'for step in range(4):\n    robot.forward(50)\n    robot.turnRight(90)']] as const;
const PLAIN = 'inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-3 text-sm font-semibold hover:border-primary disabled:opacity-50';
const ITEM = 'flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-semibold hover:bg-muted';

/** Pieces of a page go after the part that is chosen, or at its end, so the page stays whole. */
const addTo = (code: string, piece: string, language: string, after: number | null) => (language === 'html' ? addPiece(code, piece, after) : `${code.replace(/\n*$/, '')}\n${piece}\n`);

/** Which idea a saved work began from, kept on this device so a new name does not lose its steps. */
const IDEAS = 'rillcod-lab-ideas';
const keptIdeas = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(IDEAS) ?? '{}'); } catch { return {}; } };
const keepIdea = (id: string, name: string) => { try { const all = { ...keptIdeas(), [id]: name }; localStorage.setItem(IDEAS, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-60)))); } catch { /* it is only a help */ } };

/** A small menu that closes when something in it is pressed or the finger lands elsewhere. */
const Menu = ({ label, children }: { label: string; children: React.ReactNode }) => <MoreMenu label={label} className={PLAIN} wide="sm:w-64">{children}</MoreMenu>;

export function Workspace({ open, task, staff, onLeave, onSaved, onDeleted }: { open: Open; task: Task | null; staff: boolean; onLeave: () => void; onSaved: (work: Saved) => void; onDeleted: (id: string) => void }) {
  const { profile } = useAuth();
  const [work, setWork] = useState(open);
  const [state, setState] = useState<State>(open.id ? 'saved' : 'new');
  const [blocks, setBlocks] = useState(!!open.xml);
  const [idea, setIdea] = useState<Idea | null>(() => (task ? null : ideaOf(open.language, open.idea ?? open.title) ?? (open.id ? ideaOf(open.language, keptIdeas()[open.id]) : null)));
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
  useEffect(() => { if (work.id && idea && idea.name !== work.title) keepIdea(work.id, idea.name); }, [work.id, work.title, idea]);

  // On a phone the app's own bar would cover the last lines of the work.
  useEffect(() => { document.documentElement.dataset.ownBar = '1'; return () => { delete document.documentElement.dataset.ownBar; }; }, []);
  // While the phone's keyboard is up, the work takes only the room above it.
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<number | null>(null);
  useEffect(() => {
    const screen = window.visualViewport;
    if (!screen || !window.matchMedia('(pointer: coarse)').matches) return;
    const fit = () => { const up = window.innerHeight - screen.height > 120 && screen.scale < 1.05; setRoom(up && box.current ? Math.max(180, Math.round(screen.height + screen.offsetTop - box.current.getBoundingClientRect().top)) : null); };
    screen.addEventListener('resize', fit); screen.addEventListener('scroll', fit);
    return () => { screen.removeEventListener('resize', fit); screen.removeEventListener('scroll', fit); };
  }, []);

  const picked = useRef<number | null>(null);
  const insert = (piece: string) => { change({ code: addTo(latest.current.code, piece, work.language, picked.current) }); if (work.language === 'html') setNote(picked.current == null ? 'It is at the end of your page.' : 'It is after the part you chose.'); };
  const keepPicture = useCallback(async (file: File): Promise<string> => {
    const body = new FormData(); body.append('file', file);
    const res = await fetch('/api/lab/pictures', { method: 'POST', body });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.data?.url) throw new Error(json.error || 'The picture was not added. Please try again.');
    return `${window.location.origin}${json.data.url}`;
  }, []);
  const startIdea = (one: Idea) => {
    const now = latest.current, empty = !now.code.trim() || now.code === now.start;
    if (!empty && !confirm(`Start “${one.name}”? It takes the place of what is here.`)) return;
    // Only what the learner does with it is worth saving.
    if (!now.id) kept.current = { ...kept.current, code: one.code };
    setBlocks(false); setIdea(one); setNote(''); change({ code: one.code, xml: null, title: one.name });
    latest.current.start = one.code;
  };
  const addPicture = async (file: File) => {
    setNote('Adding your picture…');
    try {
      insert(`<img src="${await keepPicture(file)}" alt="Say what is in the picture" style="max-width:100%;border-radius:1rem">`);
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
    <div ref={box} className="flex min-h-0 flex-1 flex-col" style={room ? { flex: 'none', height: room } : undefined}>
      <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border bg-card px-3 py-1.5 ${room ? 'hidden' : ''}`}>
        <button type="button" onClick={() => void leave()} className="min-h-11 px-1 text-sm font-semibold text-primary">Back</button>
        {mayEdit ? <input aria-label="Name of this work" value={work.title} maxLength={90} onChange={(event) => change({ title: event.target.value })} className="min-h-11 min-w-0 flex-1 basis-24 rounded-lg border border-transparent bg-transparent px-2 text-base font-bold outline-none hover:border-border focus:border-primary" />
          : <p className="min-w-0 flex-1 break-words px-2 text-base font-bold">{work.title}<span className="block text-sm font-normal text-muted-foreground">Made by {work.owner}. What you try here is not saved.</span></p>}
        <span role="status" className={`text-sm ${state === 'problem' ? 'font-semibold text-destructive' : 'text-muted-foreground'}`}>{mayEdit ? says : ''}{state === 'problem' && <button type="button" onClick={() => void save()} className="ml-2 min-h-11 text-primary">Try again</button>}</span>
        <div className="order-last flex w-full flex-wrap items-center gap-2 empty:hidden sm:order-none sm:w-auto">
          {typing && isBuildLanguage(work.language) && (staff || profile?.role === 'student') && mayEdit && work.code.trim() && <button type="button" onClick={() => setHelp('hint')} className={PLAIN}>Hint</button>}
          {typing && isBuildLanguage(work.language) && !task && !blocks && (staff || profile?.role === 'student') && mayEdit && <button type="button" onClick={() => setAi(true)} className={PLAIN}>Build with AI</button>}
          {(work.language === 'python' || work.language === 'javascript' || work.language === 'robotics') && mayEdit && <button type="button" onClick={() => { if (!blocks && !work.xml && work.code.trim() && work.code !== work.start && !confirm('Blocks begin empty. Your typed code will be replaced when you add a block. Go on?')) return; if (blocks) change({ xml: null }); setBlocks(!blocks); }} className={PLAIN}>{blocks ? 'Type the code' : 'Use blocks'}</button>}
          {(work.language === 'html' || work.language === 'robotics') && mayEdit && (
            <Menu label="Add">
              {work.language === 'html' && <label className={`${ITEM} cursor-pointer`}>A picture<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void addPicture(file); }} /></label>}
              {(work.language === 'html' ? PIECES : ORDERS).map(([name, piece]) => <button key={name} type="button" className={ITEM} onClick={() => insert(piece)}>{name}</button>)}
            </Menu>
          )}
          {task && !staff && !marked && <button type="button" disabled={busy || !work.code.trim()} onClick={() => void handIn()} className="min-h-11 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50">{busy ? 'Handing in…' : handed?.status === 'submitted' ? 'Hand in again' : 'Hand in'}</button>}
        </div>
          <Menu label="More">
            <button type="button" className={ITEM} onClick={download}>Download the file</button>
            <button type="button" className={ITEM} onClick={() => void copy()}>Copy the code</button>
            {profile?.role === 'student' && <button type="button" className={ITEM} onClick={() => void vault()}>Keep a copy in my Code Vault</button>}
            {work.language === 'html' && work.id && <div data-stay className="border-t border-border px-3 py-1"><SiteSwitch projectId={work.id} staff={staff} /></div>}
            {mayEdit && work.id && <button type="button" className={`${ITEM} text-destructive`} onClick={() => void remove()}>Delete this work</button>}
          </Menu>
      </div>
      {note && <p role="status" className="flex items-center justify-between gap-3 border-b border-border bg-muted/50 px-4 text-sm">{note}<button type="button" onClick={() => setNote('')} className="min-h-11 font-semibold text-primary">Close</button></p>}
      <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
      {!room && !(work.owner && !idea) && <Guide task={task && { ...task, work: handed }} idea={idea} ideas={LAB_EXAMPLES[work.language] ?? []} code={work.code} onIdea={startIdea} />}
      <div className="min-h-0 min-w-0 flex-1">
        {typing ? (
          <IntegratedCodeRunner split height="100%" language={work.language} title={work.title} value={work.code} goals={idea?.goals} onPicked={(at) => { picked.current = at; }} onPicture={mayEdit ? keepPicture : undefined} onChange={(code) => change({ code })} onOutput={(words) => { output.current = words; }}
            editor={blocks ? <BlocklyEditor xml={work.xml ?? undefined} language={work.language} onChange={(xml: string, code: string) => { if (code.trim() || latest.current.xml) change({ xml, code }); }} /> : undefined} />
        ) : <ScratchBuilder code={work.code} onChange={(code) => change({ code })} />}
      </div>
      </div>
      {help && isBuildLanguage(work.language) && (
        <CodeHelp why={help} language={work.language} code={latest.current.code} output={output.current} about={[task?.title ?? work.title, task?.instructions ?? task?.description].filter(Boolean).join('. ')} seed={task?.id ?? work.key} staff={staff}
          onRead={(says) => { read.current = { code: latest.current.code, says }; if (help === 'hand-in') { setHelp(null); void handIn(); } }} onClose={() => setHelp(null)} />
      )}
      {ai && isBuildLanguage(work.language) && <BuildWithAI language={work.language} code={work.code} started={!!work.code.trim() && work.code !== work.start} onUse={(code) => { change({ code }); setNote(staff ? 'The code is in the editor.' : 'It is in your editor. Now change one thing yourself.'); }} onClose={() => setAi(false)} />}
    </div>
  );
}
