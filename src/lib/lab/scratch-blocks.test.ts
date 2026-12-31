import { describe, expect, it } from 'vitest';
import { blockLines, linesForStage, moveBlock, partOf, placeBlock, SCRATCH_PARTS } from './scratch-blocks';
import { scratchSteps } from './scratch-steps';

const text = (lines: ReturnType<typeof blockLines>) => lines.map((line) => '  '.repeat(line.depth) + line.text).join('\n');

describe('putting Scratch blocks together', () => {
  it('reads older work, and every block belongs to its own part', () => {
    expect(text(blockLines('when 🚩 clicked\nturn ↻ (15) degrees\nend'))).toBe('when green flag clicked\nturn right (15) degrees');
    for (const part of SCRATCH_PARTS) for (const block of part.blocks) expect(partOf(block).name, block).toBe(part.name);
  });
  it('puts the next block inside a loop, and the one after beside it', () => {
    let now = { lines: blockLines('when green flag clicked'), at: 0 };
    for (const block of ['repeat (4)', 'move (100) steps', 'turn right (90) degrees']) now = placeBlock(now.lines, now.at, block);
    expect(text(now.lines)).toBe('when green flag clicked\nrepeat (4)\n  move (100) steps\n  turn right (90) degrees');
    expect(scratchSteps(linesForStage(now.lines)).at(-1)).toMatchObject({ x: 0, y: 0 });
  });
  it('puts else after everything inside its if', () => {
    const lines = blockLines('if <[score] > (5)> then\n  say [Yes]\n  hide');
    expect(text(placeBlock(lines, 1, 'else').lines)).toBe('if <[score] > (5)> then\n  say [Yes]\n  hide\nelse');
  });
  it('moves a loop with what is inside it, and never breaks the order', () => {
    const lines = blockLines('show\nrepeat (2)\n  hide\nnext costume');
    expect(text(moveBlock(lines, 1, 'up')!.lines)).toBe('repeat (2)\n  hide\nshow\nnext costume');
    expect(text(moveBlock(lines, 1, 'down')!.lines)).toBe('show\nnext costume\nrepeat (2)\n  hide');
    expect(text(moveBlock(lines, 2, 'out')!.lines)).toBe('show\nrepeat (2)\nhide\nnext costume');
    expect(moveBlock(lines, 0, 'in')).toBeNull();
    expect(moveBlock(lines, 0, 'up')).toBeNull();
  });
  it('does not let an empty loop swallow the next block', () => {
    const steps = scratchSteps(linesForStage(blockLines('when green flag clicked\nrepeat (3)\nmove (10) steps')));
    expect(steps.at(-1)!.x).toBe(10);
  });
});
