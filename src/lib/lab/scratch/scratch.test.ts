import { describe, expect, it } from 'vitest';
import { BLOCKS, lineOf, readProject, writeProject, type Block, type Value } from './blocks';
import { runFor, ScratchRun } from './run';
import { whyBlock } from './why';

const again = (code: string) => writeProject(readProject(code));
const main = (code: string, seconds = 3, meanwhile?: Parameters<typeof runFor>[3]) => runFor(readProject(code), seconds, { random: () => 0.5 }, meanwhile);

describe('blocks as words', () => {
  it('reads every block back exactly as it was written', () => {
    for (const one of BLOCKS) {
      if (one.op === 'var') continue;
      const block: Block = { op: one.op, a: one.slots.map((slot): Value => (slot.kind === 'b' ? { op: 'mousedown', a: [] } : slot.first)), ...(one.shape === 'holds' && { inside: [{ op: 'show', a: [] }] }), ...(one.also && { otherwise: [{ op: 'hide', a: [] }] }) };
      const place: Block = one.shape === 'value' ? { op: 'say', a: [block] } : one.shape === 'yesno' ? { op: 'waituntil', a: [block] } : block;
      const project = { backdrop: 'Plain', sprites: [{ name: 'Robot', look: 'robot', x: 0, y: 0, size: 100, scripts: [[...(one.shape === 'hat' ? [] : [{ op: 'flag', a: [] }]), place]] }] };
      expect(readProject(writeProject(project)), lineOf(block)).toEqual(project);
    }
  });
  it('keeps sprites, the backdrop, loose blocks and values inside values', () => {
    const code = 'backdrop [Beach]\n\nsprite [Ada] look [girl] at x: (-100) y: (20) size (80)\nwhen green flag clicked\nset [score] to (0)\nrepeat until <<(score) > (5)> or <touching [Ball] ?>>\n  change [score] by (pick random (1) to (3))\n  say (join [Score: ] (score)) for (0.5) seconds\nif <(score) = (6)> then\n  show\nelse\n  hide\n\n// not joined yet\nmove (10) steps\n\nsprite [Ball] look [ball] at x: (0) y: (0) size (100)\nwhen this sprite clicked\nset [name] to [Ada (the best)]';
    expect(again(code)).toBe(code);
  });
  it('never loses a line it does not know', () => {
    expect(again('when green flag clicked\nmake it rain')).toBe('when green flag clicked\nmake it rain');
  });
  it('reads older work and lessons, however they were written', () => {
    expect(again('when 🚩 clicked\nturn ↻ (15) degrees\nrepeat 4 times\n  move 10 steps\n  say "Hi" for 2 secs\nend')).toBe('when green flag clicked\nturn right (15) degrees\nrepeat (4)\n  move (10) steps\n  say [Hi] for (2) seconds');
    expect(again('when flag clicked\nif (answer) = Benin City then\n  say Correct! for 2 secs\nelse\n  say Try again! for 2 secs')).toContain('if <(answer) = [Benin City]> then\n  say [Correct!] for (2) seconds\nelse\n');
    expect(again('set [score] to (0)\nif <[score] > (5)> then\n  say [join Hello answer]')).toContain('if <(score) > (5)> then\n  say (join [Hello ] (answer))');
    expect(again('when flag clicked\nset n to 0\nrepeat 3\nchange n by 1\nend\nsay n')).toContain('repeat (3)\n  change [n] by (1)\nsay (n)');
    expect(again('define jump\nchange y by 50\n\nwhen flag clicked\njump')).toContain('do [jump]');
  });
  it('an empty loop does not swallow the next block', () => {
    expect(readProject('when green flag clicked\nrepeat (3)\nmove (10) steps').sprites[0].scripts[0]).toHaveLength(3);
  });
});

describe('the live stage', () => {
  it('draws a square and comes home', () => {
    const run = main('when green flag clicked\npen down\nrepeat (4)\n  move (100) steps\n  turn right (90) degrees');
    expect(run.sprites[0]).toMatchObject({ x: 0, y: 0, dir: 90 });
    expect(run.lines.filter((line) => line.x1 !== line.x2 || line.y1 !== line.y2)).toHaveLength(4);
    expect(run.running).toBe(false);
  });
  it('moves a little in every picture, and a loop with no end keeps going', () => {
    const seen: number[] = [];
    const run = main('when green flag clicked\nforever\n  move (2) steps', 1, (now) => seen.push(now.sprites[0].x));
    expect(new Set(seen).size).toBeGreaterThan(25);
    expect(run.running).toBe(true);
  });
  it('glides, waits and speaks in real time', () => {
    const run = main('when green flag clicked\nglide (1) secs to x: (100) y: (0)\nsay [There!]', 0.5);
    expect(run.sprites[0].x).toBeGreaterThan(30); expect(run.sprites[0].x).toBeLessThan(70); expect(run.sprites[0].say).toBeNull();
    for (let i = 0; i < 30; i += 1) run.tick();
    expect(run.sprites[0]).toMatchObject({ x: 100, say: { words: 'There!' } });
  });
  it('listens to keys, clicks and answers', () => {
    const run = main('when [right arrow] key pressed\nchange x by (10)\n\nwhen this sprite clicked\nask [Name?] and wait\nsay (join [Hello ] (answer))', 0.1);
    run.press('right arrow'); run.tick(); run.press('right arrow'); run.tick();
    expect(run.sprites[0].x).toBe(20);
    run.click(run.sprites[0].id); run.tick();
    expect(run.asking?.words).toBe('Name?');
    run.reply('Testa'); run.tick(); run.tick();
    expect(run.sprites[0].say?.words).toBe('Hello Testa');
  });
  it('plays a game: two sprites touch, a message is sent, the score goes up', () => {
    const run = main('sprite [Ada] look [girl] at x: (-100) y: (0) size (100)\nwhen green flag clicked\nforever\n  move (10) steps\n  if <touching [Mango] ?> then\n    broadcast [caught] and wait\n    stop [this script]\n\nsprite [Mango] look [mango] at x: (100) y: (0) size (100)\nwhen I receive [caught]\nhide\nchange [score] by (1)', 2);
    expect(run.vars.get('score')).toBe(1);
    expect(run.sprites.find((one) => one.name === 'Mango')!.shown).toBe(false);
    expect(run.running).toBe(false);
  });
  it('makes clones, and stopping takes them away', () => {
    const run = main('when green flag clicked\nrepeat (5)\n  create clone of myself\n\nwhen I start as a clone\ngo to [random position]\nwait (1) seconds\ndelete this clone', 0.4);
    expect(run.sprites).toHaveLength(6);
    for (let i = 0; i < 60; i += 1) run.tick();
    expect(run.sprites).toHaveLength(1);
  });
  it('turns back at the edge and stays on the stage', () => {
    const seen: number[] = [];
    main('when green flag clicked\nforever\n  move (20) steps\n  if on edge, bounce', 4, (now) => seen.push(now.sprites[0].x));
    expect(Math.max(...seen)).toBeLessThanOrEqual(240); expect(Math.min(...seen)).toBeLessThan(0);
  });
  it('a block that does itself never freezes the page', () => {
    expect(main('define [jump]\ndo [jump]\n\nwhen green flag clicked\ndo [jump]\nsay [end]', 5).sprites).toHaveLength(1);
  });
  it('runs blocks with no "when", as older work did', () => {
    expect(main('move (10) steps\nsay [Hello!]').sprites[0]).toMatchObject({ x: 10, say: { words: 'Hello!' } });
  });
  it('one block at a time when asked to go slowly', () => {
    const run = main('when green flag clicked\nmove (10) steps\nmove (10) steps', 0);
    run.slow = true; run.tick(); expect(run.sprites[0].x).toBe(0);
    for (let i = 0; i < 45; i += 1) run.tick();
    expect(run.sprites[0].x).toBe(10);
  });
});

describe('step by step', () => {
  it('says what a block does with the values of that moment, and waits for a press when held', () => {
    const run = new ScratchRun(readProject('when green flag clicked\nset [score] to (2)\nchange [score] by (3)\nif <(score) > (4)> then\n  move (10) steps'));
    run.slow = true; run.held = true; run.flag(); run.tick();
    const says: string[] = [];
    for (let i = 0; i < 4; i += 1) { says.push(run.doing[0].why); for (let n = 0; n < 90; n += 1) run.tick(); expect(run.doing[0].why).toBe(says[i]); run.forward(); run.tick(); }
    expect(says).toEqual(['Puts 2 in score. What was there before is gone.', 'score was 2. It gets 3 more, so now it is 5.', 'Is score (5) bigger than 4? Yes, so it does the blocks inside.', 'Walks 10 steps to the right.']);
    expect(run.sprites[0].x).toBe(10);
  });
  it('has words for every block', () => {
    for (const one of BLOCKS) {
      if (['hat', 'value', 'yesno'].includes(one.shape)) continue;
      const run = new ScratchRun(readProject(''));
      const why = whyBlock({ op: one.op, a: one.slots.map((slot) => (slot.kind === 'b' ? '' : slot.first)) }, { value: (value) => String(value ?? ''), yes: () => false, vars: run.vars, x: 0, y: 0, dir: 90, costume: 1, pen: false });
      expect(why, one.op).toMatch(/^\S.*[.?”]$/); expect(why, one.op).not.toMatch(/undefined|NaN|Does this block/);
    }
  });
});
