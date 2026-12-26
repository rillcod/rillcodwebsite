import { describe, expect, it } from 'vitest';
import type { PuzzleKind } from '@/lib/workbook/activities';
import { fromPoints, ideaFor, IDEAS } from './code-questions';
import { buildRounds, ROUNDS, stepReached } from './game';
import { seeded } from './ask';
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
      expect(rounds.map((item) => item.step)).toEqual(harder ? [1, 2, 3, 3, 3] : level === 'first' ? [undefined, 1, 1, 2, 2] : [undefined, 1, 2, 3, 3]);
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
  it('has different, answerable questions at every step for every idea', () => {
    for (const [idea, climb] of Object.entries(IDEAS)) for (const makers of [climb.read, climb.find, climb.write]) {
      const seen = new Set<string>();
      for (let seed = 0; seed < 60; seed += 1) for (const make of makers) {
        const round = make(seeded(seed));
        expect(round.options.length === 3 && new Set(round.options).size === 3 && round.answer >= 0, `${idea} ${JSON.stringify(round)}`).toBe(true);
        seen.add(`${round.say}|${round.show}`);
      }
      expect(seen.size, `${idea} repeats itself`).toBeGreaterThanOrEqual(makers === climb.write ? 3 : 2);
    }
  });
  it('asks about what the class was really taught', () => {
    const at = (level: PlayLevel, topics: string[]) => topics.map((topic) => ideaFor({ topic }, level));
    expect(at('middle', ['Tower of Babel\'s Confusion & Smart Systems: Events and Sensing', 'Jesus\' Parables & Fintech Chatbots: Storytelling and Dialogue', 'David\'s Precise Aim: Navigating with X and Y Coordinates', 'Joshua\'s Walls and Automated Repetition: Loops for Efficiency', 'Building with Blocks: Functions for Modular Design']))
      .toEqual(['event', 'talk', 'move', 'repeat', 'ownBlock']);
    expect(at('older', ['Stewarding God\'s Provisions: Variables and Data Types', 'Functions & Modular Code', 'Operators, Input & String Formatting', 'Data Structures: Lists and Tuples', 'Dictionaries and Sets', 'File I/O: Reading and Writing Files', 'Error Handling with try/except', 'OOP: Methods and Inheritance', 'Modules and Packages', 'The Path of Wisdom: Making Decisions with Conditional Statements']))
      .toEqual(['python', 'functions', 'io', 'lists', 'dictionary', 'files', 'errors', 'objects', 'modules', 'choose']);
    expect(at('older', ['AI Video Generation', 'Create Images with AI', 'AI Basics & Prompts Kickoff', 'Neural Networks & AI Ethics: Bias, Fairness & Safety', 'Build a School Website', 'Styling with CSS', 'Poster Design in Canva'])).toEqual(['video', 'picture', 'prompt', 'model', 'page', 'web', 'design']);
    expect(at('first', ['Joshua\'s Walls: Loops', 'X and Y Coordinates', 'Anything'])).toEqual(['count', 'direction', 'block']);
  });
  it('keeps to the course, whatever a topic is called', () => {
    const at = (course: string, level: PlayLevel, topic: string) => ideaFor({ topic, course }, level);
    expect(at('Python for Beginners', 'middle', 'The Grand Design: Introduction to Python and Programming')).toBe('python');
    expect(at('Python for Beginners', 'middle', 'Stewarding God\'s Provisions: Variables and Data Types')).toBe('python');
    expect(at('Creative Coding with Scratch', 'older', 'Design a Game with Variables')).toBe('score');
    expect(at('Generative Art & Visual Storytelling', 'middle', 'AI Video Generation')).toBe('video');
    expect(at('Web & App Creation with AI', 'middle', 'Build a School Website')).toBe('page');
    const scratch = new Set(['block', 'direction', 'move', 'event', 'talk', 'count', 'repeat', 'score', 'ownBlock', 'lights', 'chart', 'sorter']);
    for (const topic of ['The Grand Design', 'File I/O', 'Prompts', 'Website', 'Decisions', 'Modules', 'Loops', 'Robots', 'Stories']) {
      expect(scratch.has(at('Python for Beginners', 'middle', topic) ?? 'python') && topic !== 'x', topic).toBe(false);
      expect(scratch.has(at('Creative Coding with Scratch', 'older', topic) ?? 'block'), topic).toBe(true);
    }
  });
  it('uses the lesson’s own points for a topic nobody planned for', () => {
    const lesson = { topic: 'Safe Online Banking', points: ['A strong password has letters and numbers', 'Never share your secret code with a caller', 'Check the address before paying anyone'] };
    expect(ideaFor(lesson, 'older')).toBeNull();
    const own = fromPoints(lesson)!;
    for (let seed = 0; seed < 100; seed += 1) {
      const round = own.write[0](seeded(seed));
      expect(lesson.points.map((item) => item.toLowerCase())).toContain(round.show.replace('❓', round.options[round.answer]).toLowerCase());
    }
    expect(fromPoints({ topic: 'X', points: ['Short'] })).toBeNull();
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
