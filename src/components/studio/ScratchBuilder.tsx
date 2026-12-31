'use client';

import { useMemo, useState } from 'react';
import { ScratchStage } from './WatchItRun';
import { blockLines, linesForStage, placeBlock, moveBlock, SCRATCH_PARTS, partOf, type BlockLine } from '@/lib/lab/scratch-blocks';

const TOOL = 'min-h-11 rounded-lg border border-border bg-card px-3 text-sm font-semibold disabled:opacity-40';

/** One block, with its numbers and words open to change. */
function Block({ line, picked, onPick, onText }: { line: BlockLine; picked: boolean; onPick: () => void; onText: (text: string) => void }) {
  const part = partOf(line.text);
  const pieces = line.text.split(/(\([^()]*\)|\[[^\][]*\])/);
  return (
    <li style={{ marginLeft: line.depth * 20 }}>
      <div onClick={onPick} onFocus={onPick} className={`flex w-fit max-w-full flex-wrap items-center gap-1.5 rounded-lg border-2 px-3 py-1.5 text-sm font-bold ${part.look} ${picked ? 'ring-2 ring-foreground ring-offset-2 ring-offset-background' : ''}`}>
        {pieces.map((piece, i) => {
          if (!/^[([].*[)\]]$/.test(piece)) return piece.trim() ? <span key={i}>{piece.trim()}</span> : null;
          const round = piece[0] === '(', words = piece.slice(1, -1);
          return <input key={i} aria-label={`Change ${words || 'this'} in ${line.text.replace(/[[\]()<>]/g, '')}`} value={words} maxLength={60}
            onChange={(event) => { const next = [...pieces]; const said = event.target.value.replace(/[()[\]\n]/g, ''); next[i] = round ? `(${said})` : `[${said}]`; onText(next.join('')); }}
            className={`min-h-9 border border-black/20 bg-white px-2 text-center text-sm font-semibold text-slate-900 ${round ? 'rounded-full' : 'rounded-md'}`} style={{ width: `${Math.max(4, words.length + 3)}ch` }} />;
        })}
        {!picked && <button type="button" onClick={onPick} className="sr-only focus:not-sr-only">Choose this block</button>}
      </div>
    </li>
  );
}

/** Tap a block to add it, change its numbers, then watch the whole script run. */
export function ScratchBuilder({ code, onChange }: { code: string; onChange: (code: string) => void }) {
  const lines = useMemo(() => blockLines(code), [code]);
  const [group, setGroup] = useState(SCRATCH_PARTS[0].name);
  const [chosen, setChosen] = useState<number | null>(null);
  const at = chosen != null && chosen < lines.length ? chosen : lines.length - 1;
  const save = (next: BlockLine[], pick: number) => { onChange(next.map((line) => '  '.repeat(line.depth) + line.text).join('\n')); setChosen(pick); };
  const part = SCRATCH_PARTS.find((one) => one.name === group)!;
  const stage = useMemo(() => linesForStage(lines), [lines]);
  const move = (how: 'up' | 'down' | 'in' | 'out') => { const next = moveBlock(lines, at, how); if (next) save(next.lines, next.at); };

  return (
    <div className="grid h-full gap-4 overflow-y-auto p-3 sm:p-4 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)_minmax(0,1fr)]">
      <section aria-label="Blocks to add" className="space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {SCRATCH_PARTS.map((one) => <button key={one.name} type="button" aria-pressed={group === one.name} onClick={() => setGroup(one.name)} className={`min-h-11 rounded-full border-2 px-3 text-sm font-bold ${group === one.name ? one.look : 'border-border bg-card text-foreground'}`}>{one.name}</button>)}
        </div>
        <div className="flex flex-wrap gap-2 lg:flex-col lg:items-start">
          {part.blocks.map((text) => <button key={text} type="button" onClick={() => { const next = placeBlock(lines, at, text); save(next.lines, next.at); }} className={`min-h-11 rounded-lg border-2 px-3 py-1.5 text-left text-sm font-bold ${part.look}`}>{text.replace(/[[\]()]/g, '')}</button>)}
        </div>
      </section>
      <section aria-label="Your script" className="space-y-3">
        {lines.length ? <ol className="space-y-1.5">{lines.map((line, i) => <Block key={i} line={line} picked={i === at} onPick={() => setChosen(i)} onText={(text) => save(lines.map((one, j) => (j === i ? { ...one, text } : one)), i)} />)}</ol> : <p className="rounded-xl border-2 border-dashed border-border p-5 text-sm text-muted-foreground">Tap a block to begin. Start with “when green flag clicked”.</p>}
        {lines.length > 0 && (
          <div role="group" aria-label="Move the chosen block" className="flex flex-wrap gap-2">
            <button type="button" className={TOOL} disabled={!moveBlock(lines, at, 'up')} onClick={() => move('up')}>Up</button>
            <button type="button" className={TOOL} disabled={!moveBlock(lines, at, 'down')} onClick={() => move('down')}>Down</button>
            <button type="button" className={TOOL} disabled={!moveBlock(lines, at, 'in')} onClick={() => move('in')}>Put inside</button>
            <button type="button" className={TOOL} disabled={!moveBlock(lines, at, 'out')} onClick={() => move('out')}>Take out</button>
            <button type="button" className={`${TOOL} text-destructive`} onClick={() => save(lines.filter((_, i) => i !== at), Math.max(0, at - 1))}>Remove</button>
          </div>
        )}
      </section>
      <section aria-label="Watch it" className="space-y-3">
        <ScratchStage key={code} blocks={stage} />
        <p className="text-sm text-muted-foreground">This is a small stage for trying ideas. Sounds and extra sprites work in Scratch itself.</p>
      </section>
    </div>
  );
}
