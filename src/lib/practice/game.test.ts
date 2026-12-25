import { describe, expect, it } from 'vitest';
import type { PuzzleKind } from '@/lib/workbook/practice-sheet';
import { buildRounds, ROUNDS, stageFor, stepReached } from './game';
import { classLevel, heldStep, lessonLevels, levelOf, nextStep, pathFor, playLevel, startWith, type Path, type PlayLevel } from './steps';

const kinds: PuzzleKind[] = ['score', 'pattern', 'choice', 'sort', 'screen', 'chart', 'lights', 'story'];
const levels: PlayLevel[] = ['first', 'young', 'middle', 'older'];
const path = (level: PlayLevel, more: Partial<Path> = {}): Path => ({ level, writes: level !== 'first', harder: false, ...more });

describe('the home practice game', () => {
  it('always has five different questions, one right answer among three, climbing in order', () => {
    for (const kind of kinds) for (const level of levels) for (const topic of ['Loops', 'Python basics', 'HTML pages']) for (const harder of [false, true]) for (let seed = 0; seed < 80; seed += 1) {
      const rounds = buildRounds({ kind, topic }, path(level, { harder }), seed);
      expect(rounds).toHaveLength(ROUNDS);
      expect(new Set(rounds.map((item) => `${item.say}|${item.show}`)).size, JSON.stringify(rounds)).toBe(ROUNDS);
      for (const round of rounds) {
        expect(new Set(round.options).size, JSON.stringify(round)).toBe(3);
        expect(round.answer).toBeGreaterThanOrEqual(0);
      }
      expect(rounds.map((item) => item.step)).toEqual(level === 'first' ? [undefined, 1, 1, 2, 2] : [undefined, 1, 2, 3, 3]);
    }
  });
  it('works the sums and the missing numbers out correctly', () => {
    let checked = 0;
    for (let seed = 0; seed < 400; seed += 1) {
      const [sum] = buildRounds({ kind: 'score', topic: 'Scores' }, path('middle'), seed);
      const rest = buildRounds({ kind: 'pattern', topic: 'Loops' }, path('middle'), seed);
      const [, a, sign, b] = /(\d+)\s+([+−])\s+(\d+)/.exec(sum.show)!;
      expect(sum.options[sum.answer]).toBe(String(sign === '+' ? +a + +b : +a - +b));
      for (const round of rest) {
        const need = /must move (\d+) steps/.exec(round.say), each = /move (\d+) steps/.exec(round.show);
        if (need && each) { checked += 1; expect(+round.options[round.answer] * +each[1]).toBe(+need[1]); }
      }
    }
    expect(checked).toBeGreaterThan(50);
  });
  it('asks about the code the class is learning, and never jumps from blocks to typed code', () => {
    const lesson = (topic: string) => ({ kind: 'story' as const, topic });
    expect(stageFor(lesson('Moving a character'), path('young', { harder: true }))).toBe('repeat');
    expect(stageFor(lesson('Games with lives'), path('middle', { harder: true }))).toBe('score');
    expect(stageFor(lesson('First typed code in Python'), path('middle'))).toBe('python');
    expect(stageFor(lesson('Building a web page'), path('older'))).toBe('web');
    expect(stageFor({ kind: 'choice', topic: 'If and else' }, path('middle'))).toBe('score');
  });
});

describe('the learning path', () => {
  it('starts writing in Basic 2', () => {
    expect(['Nursery 3', 'Basic 1', 'Basic 2', 'Basic 4', 'JSS 2', 'SS 1', null].map(playLevel)).toEqual(['first', 'first', 'young', 'middle', 'older', 'older', 'middle']);
    expect(pathFor('Basic 1', [2, 2]).writes).toBe(false);
    expect(pathFor('Basic 2', []).writes).toBe(true);
  });
  it('changes only when two weeks agree', () => {
    expect(pathFor('Basic 5', [3])).toEqual(path('middle'));
    expect(pathFor('Basic 5', [3, 3])).toEqual(path('middle', { harder: true }));
    expect(pathFor('Basic 5', [1, 3])).toEqual(path('middle'));
    expect(pathFor('Basic 5', [1, 0])).toEqual(path('middle', { writes: false }));
  });
  it('does not let a learner skip a step', () => {
    const rounds = buildRounds({ kind: 'story', topic: '' }, path('young'), 1);
    expect(stepReached(rounds, [false, true, true, true, true])).toBe(3);
    expect(stepReached(rounds, [true, true, false, true, true])).toBe(1);
    expect(stepReached(rounds, [true, true, true, true, false])).toBe(2);
  });
  it('teaches one topic at two levels, and moves a learner to Level 2 on proof', () => {
    expect([levelOf('Basic 4', [3]), levelOf('Basic 4', [3, 1, 3]), levelOf('Basic 1', [2, 2]), levelOf('Basic 2', [2, 2])]).toEqual([1, 2, 2, 1]);
    expect(classLevel('Gabus Basic · Young Innov · Basic 1')).toEqual({ level: 'first', mixed: false });
    expect(classLevel('Christ the Redeem · Young Innov · Basic 1-6')).toEqual({ level: 'young', mixed: true });
    expect(lessonLevels('Make a bus move.', 'X · Basic 1').one).not.toMatch(/half-made/);
    expect(lessonLevels('Level 1: finish the bus. Level 2: add a second bus.', 'X · Basic 4')).toEqual({ one: 'finish the bus.', two: 'add a second bus.' });
  });
  it('tells the teacher where each learner stands and what to start with', () => {
    expect([heldStep([]), heldStep([2]), heldStep([3, 1, 1]), heldStep([3, 3, 0])]).toEqual([null, 2, 1, 3]);
    expect([nextStep('Basic 1', 2), nextStep('Basic 2', 2), nextStep('JSS 1', 3)]).toEqual([4, 3, 4]);
    expect(startWith([])).toBeNull();
    expect(startWith([2, 2, 3])).toMatch(/three blocks/);
    expect(startWith([1, 3])).toMatch(/aloud/);
  });
});
