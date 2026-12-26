import { describe, expect, it } from 'vitest';
import { scratchSteps } from './scratch-steps';

const end = (code: string, answers?: string[]) => scratchSteps(code.split('\n'), answers).at(-1)!;

describe('watching Scratch blocks', () => {
  it('draws a square and comes back to the start', () => {
    const steps = scratchSteps(['when flag clicked', 'repeat 4', '   move 100 steps', '   turn 90 degrees']);
    expect(steps).toHaveLength(1 + 4 * 3);
    expect(steps.at(-1)).toMatchObject({ x: 0, y: 0, dir: 90 });
  });
  it('reads the block however it was written', () => {
    for (const line of ['say [Hello!] for (2) seconds', "say 'Hello!' for 2 secs", 'say "Hello!" for 2 seconds', 'say Hello! for 2 secs']) expect(end(`when flag clicked\n${line}`).say).toBe('Hello!');
    expect(end('when flag clicked\nset [score v] to (0)\nchange [score v] by (5)').vars).toEqual([['score', '5']]);
  });
  it('uses the answer the learner types', () => {
    expect(end('when flag clicked\nask What is your name? and wait\nsay join Hello (answer) for 2 secs', ['Musa']).say).toBe('Hello Musa');
    const quiz = 'when flag clicked\nask What is the capital of Edo? and wait\nif (answer) = Benin City then\n   say Correct! for 2 secs\nelse\n   say Try again! for 2 secs';
    expect(end(quiz, ['Benin City']).say).toBe('Correct!');
    expect(end(quiz, ['Lagos']).say).toBe('Try again!');
  });
  it('uses a block the learner made, and a loop written without spaces', () => {
    expect(end('define jump\nchange y by 50\nchange y by -50\n\nwhen flag clicked\njump\njump').y).toBe(0);
    expect(end('when flag clicked\nset n to 0\nrepeat 3\nchange n by 1\nend\nsay n').say).toBe('3');
  });
  it('never runs without end', () => {
    expect(scratchSteps(['when flag clicked', 'forever', '  move 10 steps', '  repeat 50', '    turn 5 degrees']).length).toBeLessThan(420);
    expect(scratchSteps([])).toEqual([]);
  });
});
