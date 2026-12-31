'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BACKDROPS, namesIn, readProject, writeProject, type Project, type Script, type Sprite } from '@/lib/lab/scratch/blocks';
import { Backdrop, isPicture, LookPicture, LOOKS } from './scratch/art';
import { Stage, type StageHandle } from './scratch/Stage';

const BlockBoard = dynamic(() => import('./scratch/BlockBoard'), { ssr: false, loading: () => <p role="status" className="p-4 text-sm text-muted-foreground">Getting the blocks ready…</p> });
const TAB = 'min-h-11 flex-1 border-b-2 text-sm font-bold';

/**
 * Scratch in the Playground: drag blocks, watch them happen on a live stage, with as many characters
 * as you like. On a phone the blocks and the stage take turns; on a wide screen they stand together.
 */
export function ScratchBuilder({ code, onChange }: { code: string; onChange: (code: string) => void }) {
  const [project, setProject] = useState<Project>(() => readProject(code));
  const [ids, setIds] = useState<string[]>(() => project.sprites.map(() => crypto.randomUUID()));
  const [chosen, setChosen] = useState(0);
  const [view, setView] = useState<'blocks' | 'stage'>('blocks');
  const [adding, setAdding] = useState<'sprite' | 'backdrop' | null>(null);
  const [active, setActive] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const memory = useRef(new Map<string, object>());
  const said = useRef(code);
  // What the first look at this work would be written as, so opening it is not a change.
  const same = useRef(writeProject(project));
  const now = useRef(project);
  const stage = useRef<StageHandle | null>(null);

  const change = useCallback((next: Project) => {
    now.current = next; setProject(next);
    const words = writeProject(next);
    if (words !== said.current && words !== same.current) { said.current = words; same.current = ''; onChange(words); }
  }, [onChange]);
  // Something else changed the work, such as opening an example.
  useEffect(() => {
    if (code === said.current) return;
    said.current = code; memory.current.clear();
    const next = readProject(code);
    same.current = writeProject(next);
    now.current = next; setProject(next); setIds(next.sprites.map(() => crypto.randomUUID())); setChosen(0);
  }, [code]);

  const using = useMemo(() => namesIn(project), [project]);
  const setSprite = (at: number, more: Partial<Sprite>) => change({ ...now.current, sprites: now.current.sprites.map((one, i) => (i === at ? { ...one, ...more } : one)) });
  const boardId = ids[chosen];
  const onScripts = useCallback((scripts: Script[]) => {
    const at = ids.indexOf(boardId);
    change({ ...now.current, sprites: now.current.sprites.map((one, i) => (i === at ? { ...one, scripts } : one)) });
  }, [ids, boardId, change]);

  /** Older work is only written the new way once the learner changes something. */
  const onReady = useCallback((scripts: Script[]) => {
    const at = ids.indexOf(boardId);
    const next = { ...now.current, sprites: now.current.sprites.map((one, i) => (i === at ? { ...one, scripts } : one)) };
    now.current = next; setProject(next);
  }, [ids, boardId]);

  const free = (name: string) => { const taken = new Set(now.current.sprites.map((one) => one.name)); let next = name; for (let i = 2; taken.has(next); i += 1) next = `${name} ${i}`; return next; };
  const add = (look: string, name: string) => {
    const spot = [[0, 0], [110, 0], [-110, 0], [0, 90], [0, -90]][now.current.sprites.length % 5];
    change({ ...now.current, sprites: [...now.current.sprites, { name: free(name), look, x: spot[0], y: spot[1], size: 100, scripts: [] }] });
    setIds((old) => [...old, crypto.randomUUID()]); setChosen(now.current.sprites.length - 1); setAdding(null);
  };
  const addPicture = async (file: File) => {
    setNote('Adding your picture…');
    const body = new FormData(); body.append('file', file);
    try {
      const res = await fetch('/api/lab/pictures', { method: 'POST', body }), json = await res.json();
      if (!res.ok || !isPicture(json.data?.url)) throw new Error(json.error);
      add(json.data.url, 'My picture'); setNote('');
    } catch (error) { setNote(error instanceof Error && error.message ? error.message : 'The picture was not added. Please try again.'); }
  };
  const remove = (at: number) => {
    const who = now.current.sprites[at];
    if (who.scripts.some((script) => script.length) && !confirm(`Take away ${who.name} and all its blocks?`)) return;
    setIds((old) => old.filter((_, i) => i !== at)); setChosen(Math.max(0, at - 1));
    change({ ...now.current, sprites: now.current.sprites.filter((_, i) => i !== at) });
  };
  const rename = (at: number) => {
    const name = window.prompt('A name for this character', now.current.sprites[at].name)?.replace(/[[\]]/g, '').trim().slice(0, 30);
    if (!name || name === now.current.sprites[at].name) return;
    const old = now.current.sprites[at].name, next = free(name);
    // Blocks that speak of it, such as "touching Ball", follow the new name.
    const swap = (value: any): any => (typeof value === 'object' ? { ...value, a: value.a.map((one: any, i: number) => (typeof one === 'string' && one === old && ['goplace', 'glideplace', 'towards', 'touching', 'distance'].includes(value.op) && i === value.a.length - 1 ? next : swap(one))), ...(value.inside && { inside: value.inside.map(swap) }), ...(value.otherwise && { otherwise: value.otherwise.map(swap) }) } : value);
    memory.current.clear();
    change({ ...now.current, sprites: now.current.sprites.map((one, i) => ({ ...one, name: i === at ? next : one.name, scripts: one.scripts.map((script) => script.map(swap)) })) });
    setIds((all) => all.map(() => crypto.randomUUID()));
  };
  const start = () => { setView('stage'); requestAnimationFrame(() => stage.current?.go()); };
  const who = project.sprites[chosen] ?? project.sprites[0];

  return (
    <div className="flex h-full min-h-0 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(20rem,30rem)] lg:grid-rows-[minmax(0,1fr)]">
      <div role="tablist" aria-label="Blocks or stage" className="flex border-b border-border bg-card lg:hidden">
        <button type="button" role="tab" aria-selected={view === 'blocks'} onClick={() => setView('blocks')} className={`${TAB} ${view === 'blocks' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'}`}>Blocks</button>
        <button type="button" role="tab" aria-selected={view === 'stage'} onClick={() => setView('stage')} className={`${TAB} ${view === 'stage' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'}`}>Stage</button>
      </div>
      <section aria-label={`Blocks for ${who.name}`} className={`relative min-h-0 flex-1 bg-white ${view === 'blocks' ? '' : 'hidden lg:block'}`}>
        <BlockBoard key={boardId} id={boardId} scripts={who.scripts} using={using} active={active} memory={memory.current} onReady={onReady} onChange={onScripts} onPressStack={(script) => { stage.current?.stack(chosen, script); }} />
        <button type="button" onClick={start} aria-label="Green flag: watch it" className="absolute right-3 top-3 z-10 grid h-14 w-14 place-items-center rounded-full bg-emerald-700 text-white shadow-lg active:scale-95 lg:hidden"><svg viewBox="0 0 20 20" aria-hidden className="h-7 w-7"><path d="M4 18V2.5C8 0 12 5 17 2.5V11C12 13.5 8 8.5 4 11" fill="#fff" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" /></svg></button>
        <span className="pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full border border-slate-300 bg-white/90 px-3 py-1 text-xs font-bold text-slate-700">{who.name}</span>
      </section>
      <section aria-label="Stage and characters" className={`min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-3 lg:border-l lg:border-border ${view === 'stage' ? '' : 'hidden lg:block'}`}>
        <Stage project={project} chosen={chosen} onChoose={setChosen} onPlace={(at, x, y) => setSprite(at, { x, y })} onActive={setActive} handle={stage} />
        <div className="space-y-2">
          <p className="text-sm font-bold">Characters</p>
          <ul className="flex flex-wrap gap-2">
            {project.sprites.map((one, i) => (
              <li key={ids[i] ?? one.name}><button type="button" aria-pressed={i === chosen} onClick={() => setChosen(i)} className={`w-[5.25rem] rounded-xl border-2 p-1.5 text-center ${i === chosen ? 'border-primary bg-primary/10' : 'border-border bg-card'}`}><LookPicture look={one.look} className="mx-auto h-12 w-14" /><span className="block truncate text-xs font-bold">{one.name}</span></button></li>
            ))}
            <li><button type="button" aria-expanded={adding === 'sprite'} onClick={() => setAdding(adding === 'sprite' ? null : 'sprite')} className="grid h-full min-h-[5rem] w-[5.25rem] place-items-center rounded-xl border-2 border-dashed border-primary/60 p-1.5 text-sm font-bold text-primary">Add</button></li>
          </ul>
          {adding === 'sprite' && (
            <div className="space-y-2 rounded-xl border border-border bg-card p-2">
              <ul className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">{Object.entries(LOOKS).map(([look, { name }]) => <li key={look}><button type="button" onClick={() => add(look, name)} className="w-full rounded-lg border border-border p-1 text-center hover:border-primary"><LookPicture look={look} className="mx-auto h-10 w-12" /><span className="block truncate text-xs font-semibold">{name}</span></button></li>)}</ul>
              <label className="inline-flex min-h-11 cursor-pointer items-center text-sm font-bold text-primary">Use my own picture<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void addPicture(file); }} /></label>
            </div>
          )}
          {note && <p role="status" className="text-sm">{note}</p>}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <button type="button" onClick={() => setView('blocks')} className="min-h-11 text-sm font-bold text-primary lg:hidden">Open the blocks of {who.name}</button>
            <button type="button" onClick={() => rename(chosen)} className="min-h-11 text-sm font-semibold text-primary">Rename</button>
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">Size<input type="range" min={20} max={250} step={10} value={who.size} onChange={(event) => setSprite(chosen, { size: Number(event.target.value) })} className="w-28 accent-primary" /></label>
            {project.sprites.length > 1 && <button type="button" onClick={() => remove(chosen)} className="min-h-11 text-sm font-semibold text-destructive">Take away</button>}
          </div>
        </div>
        <div className="space-y-2">
          <button type="button" aria-expanded={adding === 'backdrop'} onClick={() => setAdding(adding === 'backdrop' ? null : 'backdrop')} className="flex min-h-11 items-center gap-3 text-sm font-bold"><svg viewBox="0 0 480 360" aria-hidden className="h-9 w-12 rounded border border-border"><Backdrop name={project.backdrop} /></svg>Background: {project.backdrop}<span className="font-semibold text-primary">Change</span></button>
          {adding === 'backdrop' && <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">{BACKDROPS.map((name) => <li key={name}><button type="button" aria-pressed={project.backdrop === name} onClick={() => { change({ ...now.current, backdrop: name }); setAdding(null); }} className={`w-full rounded-lg border-2 p-1 text-xs font-semibold ${project.backdrop === name ? 'border-primary' : 'border-border'}`}><svg viewBox="0 0 480 360" aria-hidden className="mb-1 w-full rounded"><Backdrop name={name} /></svg>{name}</button></li>)}</ul>}
        </div>
      </section>
    </div>
  );
}
