'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { anyBlock, type Project, type Script } from '@/lib/lab/scratch/blocks';
import { FRAME, HIGH, ScratchRun, shown, WIDE, type Live } from '@/lib/lab/scratch/run';
import { hush, playNote, playSound, wakeSound } from '@/lib/lab/scratch/sounds';
import { useBackCloses } from '@/hooks/useBackCloses';
import { Backdrop, Character, reachOf } from './art';

const EARS = { sound: playSound, note: playNote, hush, reach: reachOf };
const ARROWS: Record<string, string> = { ArrowUp: 'up arrow', ArrowDown: 'down arrow', ArrowLeft: 'left arrow', ArrowRight: 'right arrow', ' ': 'space' };
const SIGN: Record<string, string> = { 'up arrow': '▲', 'down arrow': '▼', 'left arrow': '◀', 'right arrow': '▶', any: 'Any key', space: 'Space' };
const PLACE: Record<string, string> = { 'up arrow': 'col-start-2 row-start-1', 'left arrow': 'col-start-1 row-start-2', 'down arrow': 'col-start-2 row-start-2', 'right arrow': 'col-start-3 row-start-2' };
const BUTTON = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-bold disabled:opacity-50';

/** The keys this project listens to, so a phone can have a button for each. */
function keysOf(project: Project): string[] {
  const keys = new Set<string>();
  anyBlock(project, (block) => { if (block.op === 'key' || block.op === 'keydown') keys.add(String(block.a[0])); return false; });
  return [...keys];
}
const facing = (one: Pick<Live, 'dir' | 'turning'>) => (one.turning === "don't rotate" ? '' : one.turning === 'left-right' ? (one.dir < 0 ? 'scale(-1 1)' : '') : `rotate(${one.dir - 90})`);

function Bubble({ who }: { who: Live }) {
  if (!who.say || !who.shown) return null;
  const x = WIDE / 2 + who.x, y = HIGH / 2 - who.y, left = x > 270, high = (reachOf(who.look) * who.size) / 100;
  return (
    <foreignObject x={left ? Math.max(4, x - 206) : Math.min(WIDE - 204, x + 6)} y={Math.max(2, y - high - 84)} width="200" height="78" style={{ pointerEvents: 'none' }}>
      <div style={{ display: 'flex', height: '100%', alignItems: 'flex-end', justifyContent: left ? 'flex-end' : 'flex-start' }}>
        <span className="motion-safe:animate-in motion-safe:zoom-in-75 motion-safe:duration-150" style={{ maxWidth: '100%', maxHeight: '100%', overflow: 'hidden', overflowWrap: 'anywhere', background: '#fff', color: '#0f172a', border: `2.5px ${who.say.think ? 'dashed' : 'solid'} #64748b`, borderRadius: who.say.think ? 24 : 14, padding: '5px 11px', font: '600 16px/1.25 system-ui, sans-serif' }}>{who.say.words}</span>
      </div>
    </foreignObject>
  );
}

/** What the outside can ask the stage to do. */
export type StageHandle = { go: () => void; stack: (sprite: number, script: Script) => void };

/** The live stage: the flag, the characters moving, keys, the mouse, questions and the pen. */
export function Stage({ project, chosen, onChoose, onPlace, onActive, handle }: {
  project: Project; chosen: number; onChoose: (sprite: number) => void; onPlace: (sprite: number, x: number, y: number) => void;
  onActive: (ids: string[]) => void; handle: React.RefObject<StageHandle | null>;
}) {
  const run = useRef<ScratchRun>(null as unknown as ScratchRun);
  run.current ??= new ScratchRun(project, EARS);
  const [, draw] = useState(0);
  const [slow, setSlow] = useState(false);
  const [held, setHeld] = useState(false);
  const [big, setBig] = useState(false);
  const [typed, setTyped] = useState('');
  const paper = useRef<HTMLCanvasElement>(null);
  const drawn = useRef(0);
  const box = useRef<SVGSVGElement>(null);
  const drag = useRef<{ sprite: number; dx: number; dy: number; moved: boolean } | null>(null);
  const tell = useRef(onActive);
  useEffect(() => { tell.current = onActive; }, [onActive]);
  const keys = useMemo(() => keysOf(project), [project]);
  useBackCloses(big, () => setBig(false));

  // A change to the blocks is shown at once, unless something is still moving.
  useEffect(() => { if (!run.current.running) { run.current = new ScratchRun(project, EARS); draw((n) => n + 1); } }, [project]);

  useEffect(() => {
    let frame = 0, last = performance.now(), said = '', wasOn = false;
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      const on = run.current.running;
      if (!on && !wasOn && run.current.active.size === 0) { last = now; return; }
      // After the screen was locked, it carries on from where it was.
      let owed = Math.min(5, Math.floor((now - last) / FRAME));
      if (!owed) return;
      last += owed * FRAME;
      if (now - last > 500) last = now;
      while (owed > 0) { run.current.tick(); owed -= 1; }
      wasOn = on;
      const ids = [...run.current.active.keys()], text = ids.join();
      if (text !== said) { said = text; tell.current(ids); }
      draw((n) => n + 1);
    };
    frame = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(frame); run.current.stop(); tell.current([]); };
  }, []);

  // Pen lines are painted once each, so a long drawing stays quick.
  useEffect(() => {
    const paint = paper.current?.getContext('2d');
    if (!paint) return;
    const { lines } = run.current;
    if (lines.length < drawn.current || !lines.length) { paint.clearRect(0, 0, WIDE * 2, HIGH * 2); drawn.current = 0; }
    paint.lineCap = 'round';
    for (; drawn.current < lines.length; drawn.current += 1) {
      const one = lines[drawn.current];
      paint.strokeStyle = one.color; paint.lineWidth = one.size * 2;
      paint.beginPath(); paint.moveTo((one.x1 + WIDE / 2) * 2, (HIGH / 2 - one.y1) * 2); paint.lineTo((one.x2 + WIDE / 2) * 2 + 0.01, (HIGH / 2 - one.y2) * 2); paint.stroke();
    }
  });

  const go = () => { wakeSound(); (document.activeElement as HTMLElement | null)?.blur?.(); if (run.current.running) run.current.stop(); run.current = new ScratchRun(project, EARS); run.current.slow = slow; run.current.held = slow && held; drawn.current = Infinity; run.current.flag(); draw((n) => n + 1); };
  const halt = () => { run.current.stop(); tell.current([]); draw((n) => n + 1); };
  useEffect(() => { handle.current = { go, stack: (sprite, script) => { wakeSound(); if (!run.current.running) run.current = new ScratchRun(project, EARS); run.current.slow = slow; run.current.held = slow && held; run.current.runStack(sprite, script); } }; return () => { handle.current = null; }; });

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const on = event.target as HTMLElement;
      if (on.closest?.('input, textarea, select, [contenteditable="true"]') || event.ctrlKey || event.metaKey || event.altKey) return;
      const name = ARROWS[event.key] ?? (/^[a-z0-9]$/i.test(event.key) ? event.key.toLowerCase() : null);
      if (!name) return;
      if (event.type === 'keyup') { run.current.release(name); return; }
      if (!keysOf(project).some((one) => one === name || one === 'any')) return;
      // The arrows move the character, not the page.
      event.preventDefault();
      wakeSound(); run.current.press(name);
    };
    window.addEventListener('keydown', key); window.addEventListener('keyup', key);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('keyup', key); };
  }, [project]);

  const at = (event: React.PointerEvent) => {
    const size = box.current!.getBoundingClientRect();
    return { x: Math.round(((event.clientX - size.left) / size.width) * WIDE - WIDE / 2), y: Math.round(HIGH / 2 - ((event.clientY - size.top) / size.height) * HIGH) };
  };
  const down = (event: React.PointerEvent, who?: Live) => {
    const spot = at(event), now = run.current;
    now.mouse = { ...spot, down: true };
    box.current!.setPointerCapture(event.pointerId);
    if (!who) return;
    const sprite = project.sprites.findIndex((one) => one.name === who.name);
    if (now.running || project.sprites[sprite]?.scripts.some((script) => script[0]?.op === 'clicked')) { wakeSound(); now.click(who.id); }
    if (!now.running) { drag.current = { sprite, dx: who.x - spot.x, dy: who.y - spot.y, moved: false }; if (sprite >= 0) onChoose(sprite); }
    event.stopPropagation();
  };
  const move = (event: React.PointerEvent) => {
    const spot = at(event);
    run.current.mouse = { ...run.current.mouse, ...spot };
    const held = drag.current;
    if (!held || run.current.running) return;
    const who = run.current.sprites[held.sprite];
    if (!who) return;
    held.moved = true;
    who.x = Math.max(-235, Math.min(235, spot.x + held.dx)); who.y = Math.max(-175, Math.min(175, spot.y + held.dy));
    draw((n) => n + 1);
  };
  const up = () => {
    run.current.mouse.down = false;
    const held = drag.current, who = held && run.current.sprites[held.sprite];
    drag.current = null;
    if (held?.moved && who) onPlace(held.sprite, Math.round(who.x), Math.round(who.y));
  };

  const now = run.current;
  const pad = (key: string) => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const end = () => { clearInterval(timer); now.release(key); };
    return (
      <button key={key} type="button" aria-label={`Press ${key}`} className={`grid min-h-14 select-none place-items-center rounded-2xl border-2 border-border bg-card px-4 text-lg font-bold active:bg-primary active:text-primary-foreground ${PLACE[key] ?? ''}`} style={{ touchAction: 'none' }} onContextMenu={(event) => event.preventDefault()}
        onPointerDown={(event) => { event.preventDefault(); const at = event.currentTarget; at.setPointerCapture(event.pointerId); wakeSound(); now.press(key); timer = setInterval(() => run.current.press(key), 60); at.addEventListener('pointerup', end, { once: true }); at.addEventListener('pointercancel', end, { once: true }); at.addEventListener('lostpointercapture', end, { once: true }); }}>{SIGN[key] ?? key}</button>
    );
  };
  const arrows = keys.filter((key) => PLACE[key]), others = keys.filter((key) => !PLACE[key]);
  return (
    <div className={big ? 'fixed inset-0 z-[130] flex flex-col gap-2 overflow-y-auto bg-background p-2 pt-[max(0.5rem,env(safe-area-inset-top))]' : 'space-y-2'}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={go} aria-label="Green flag: start" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-5 text-sm font-bold text-white hover:bg-emerald-800"><svg viewBox="0 0 20 20" aria-hidden className="h-5 w-5"><path d="M4 18V2.5C8 0 12 5 17 2.5V11C12 13.5 8 8.5 4 11" fill="#fff" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" /></svg>{now.running ? 'Start again' : 'Start'}</button>
        <button type="button" onClick={halt} disabled={!now.running} aria-label="Stop" className={BUTTON}><span aria-hidden className="h-4 w-4 rounded-[4px] bg-red-600" />Stop</button>
        <button type="button" aria-pressed={slow} onClick={() => { setSlow(!slow); setHeld(false); now.slow = !slow; now.held = false; if (!slow && !now.running) setTimeout(() => handle.current?.go()); }} className={`${BUTTON} ${slow ? 'border-primary bg-primary/10 text-primary' : ''}`}>Step by step</button>
        <button type="button" onClick={() => setBig(!big)} aria-label={big ? 'Make it small' : 'Full screen'} title={big ? 'Make it small' : 'Full screen'} className={`${BUTTON} ml-auto w-11 !px-0`}><svg viewBox="0 0 20 20" aria-hidden className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={big ? 'M8 3v5H3M12 3v5h5M8 17v-5H3M12 17v-5h5' : 'M3 8V3h5M17 8V3h-5M3 12v5h5M17 12v5h-5'} /></svg></button>
      </div>
      {slow && (
        <div className="space-y-2 rounded-xl border-l-4 border-primary bg-primary/5 px-3 py-2">
          <div aria-live="polite" className="min-h-14 space-y-1.5">
            {now.doing.length ? now.doing.map((one, i) => <p key={one.who} className={`break-words text-base ${i ? 'hidden text-muted-foreground sm:block' : ''}`}><strong className="block text-sm">{one.who}: {one.line}</strong>{one.why}</p>) : <p className="text-sm">Press Start. Each block glows and says what it does.</p>}
          </div>
          {now.running && <div className="flex gap-2"><button type="button" onClick={() => { now.held = !held; setHeld(!held); }} className={BUTTON}>{held ? 'Play' : 'Pause'}</button><button type="button" onClick={() => { now.held = true; setHeld(true); now.forward(); }} className={BUTTON}>Next block</button></div>}
        </div>
      )}
      <div className="relative mx-auto w-full overflow-hidden rounded-xl border border-border bg-white" style={{ aspectRatio: '4 / 3', maxWidth: big ? 'min(100%, calc((100dvh - 9rem) * 4 / 3))' : undefined }}>
        <svg viewBox={`0 0 ${WIDE} ${HIGH}`} aria-hidden className="absolute inset-0 h-full w-full"><Backdrop name={now.backdrop} /></svg>
        <canvas ref={paper} width={WIDE * 2} height={HIGH * 2} aria-hidden className="absolute inset-0 h-full w-full" />
        <svg ref={box} viewBox={`0 0 ${WIDE} ${HIGH}`} role="img" aria-label={`The stage. ${now.sprites.filter((one) => one.shown && !one.clone).map((one) => `${one.name} is at x ${Math.round(one.x)}, y ${Math.round(one.y)}${one.say ? ` and says ${one.say.words}` : ''}`).join('. ')}`}
          onPointerDown={(event) => down(event)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} className="absolute inset-0 h-full w-full select-none" style={{ touchAction: 'none' }}>
          {now.stamps.map((one, i) => <g key={i} transform={`translate(${WIDE / 2 + one.x} ${HIGH / 2 - one.y}) ${facing(one)} scale(${one.size / 100})`} style={{ filter: one.color ? `hue-rotate(${one.color * 1.8}deg)` : undefined }}><Character look={one.look} costume={one.costume} /></g>)}
          {now.sprites.filter((one) => one.shown).map((one) => (
            <g key={one.id} transform={`translate(${WIDE / 2 + one.x} ${HIGH / 2 - one.y}) ${facing(one)} scale(${one.size / 100})`} opacity={1 - one.ghost / 100} onPointerDown={(event) => down(event, one)} style={{ cursor: now.running ? 'pointer' : 'grab', filter: one.color ? `hue-rotate(${one.color * 1.8}deg)` : undefined }}>
              {!now.running && !one.clone && project.sprites.length > 1 && project.sprites[chosen]?.name === one.name && <circle r={reachOf(one.look) + 16} fill="none" stroke="#2563eb" strokeWidth="2.5" strokeDasharray="6 6" opacity=".7" />}
              <circle r={reachOf(one.look)} fill="transparent" /><Character look={one.look} costume={one.costume} />
            </g>
          ))}
          {now.sprites.map((one) => <Bubble key={one.id} who={one} />)}
        </svg>
        {now.vars.size > 0 && <dl className="pointer-events-none absolute left-1.5 top-1.5 flex max-w-[70%] flex-wrap gap-1">{[...now.vars].map(([name, held]) => <div key={name} className="flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-100/95 px-2 py-0.5 text-xs font-bold text-slate-800 sm:text-sm"><dt>{name}</dt><dd className="min-w-7 rounded bg-orange-700 px-1.5 text-center tabular-nums text-white">{shown(held)}</dd></div>)}</dl>}
      </div>
      {now.asking && (
        <form onSubmit={(event) => { event.preventDefault(); now.reply(typed); setTyped(''); }} className="flex items-end gap-2">
          <label className="min-w-0 flex-1 text-sm font-semibold">{now.asking.words || 'Your answer'}<input autoFocus value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3 text-base font-normal" /></label>
          <button type="submit" className="min-h-11 rounded-lg bg-primary px-5 text-sm font-bold text-primary-foreground">Enter</button>
        </form>
      )}
      {keys.length > 0 && (
        <div role="group" aria-label="Keys to press" className={`flex flex-wrap items-end justify-between gap-3 ${big ? '' : 'lg:hidden'}`}>
          {arrows.length > 0 && <div className="grid grid-cols-3 grid-rows-2 gap-1.5">{arrows.map(pad)}</div>}
          {others.length > 0 && <div className="flex flex-wrap gap-1.5">{others.slice(0, 10).map(pad)}</div>}
        </div>
      )}
    </div>
  );
}
