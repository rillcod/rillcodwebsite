import { describe, expect, it } from 'vitest';
import { LAB_EXAMPLES } from '@/data/lab-examples';
import { JS_RUN, plainJsError } from './js-runner';
import { withMarkers } from './js-steps';
import type { PyRun } from './python-runner';
import { holdsTo, question, whyStep } from './step-why';

const rillcodRun = new Function('self', `${JS_RUN}; return rillcodRun;`)(globalThis) as (job: object, still: () => void) => Promise<PyRun>;
async function run(code: string, answers: string[] = []): Promise<PyRun> {
  const luck = Math.random, marked = withMarkers(code);
  if ('broken' in marked) return { out: '', asks: null, error: { line: marked.broken, kind: 'SyntaxError', words: '' }, steps: [], more: false };
  try { return await rillcodRun({ source: marked.code, names: marked.names, answers, seed: 3 }, () => {}); } finally { Math.random = luck; }
}
const story = (made: PyRun, code: string, language = 'javascript') => made.steps.map((step, at) => `${step.line}: ${whyStep(made, at, code, language).join(' ')}`);

describe('JavaScript, one line at a time', () => {
  it('watches loops, questions and boxes with their real values', async () => {
    const code = 'let total = 0;\nfor (const n of [2, 5]) {\n  total = total + n;\n  if (total > 6) {\n    console.log("big", total);\n  }\n}\nconsole.log(total);';
    const made = await run(code);
    expect(made.error).toBeNull();
    expect(made.out).toBe('big 7\n7');
    expect(story(made, code)).toEqual([
      '1: It makes a box called total and puts 0 in it.',
      '2: Time 1 round the loop. n is now 2.',
      '3: 0 + 2 is 2. total now holds 2.',
      '4: Is total (2) bigger than 6? No. So it leaves the lines inside and goes to line 2.',
      '2: Time 2 round the loop. n is now 5.',
      '3: 2 + 5 is 7. total now holds 7.',
      '4: Is total (7) bigger than 6? Yes. So it does the lines inside.',
      '5: It shows: big 7 It looked inside total to know what to show.',
      '8: It shows: 7 It looked inside total to know what to show.',
    ]);
  });
  it('goes into a function, back out, and keeps the learner’s own names apart', async () => {
    const code = 'function area(w, h) {\n  return w * h;\n}\nconst __ = 1;\nconst size = area(3, 4);\nconst n = "x";\nconsole.log(size, n);';
    const made = await run(code);
    expect(made.out).toBe('12 x');
    expect(story(made, code).join('\n')).toContain('It goes to the steps of area, on line 1, with w = 3 and h = 4.');
  });
  it('waits for answers, timers and says which line broke', async () => {
    expect((await run('const a = prompt("Name?");\nconsole.log(a);')).asks).toBe('Name?');
    const said = await run('const a = prompt("Name?");\nconsole.log("Hi " + a);', ['Ada']);
    expect(said.out).toBe('Name? Ada\nHi Ada');
    expect((await run('let i = 0;\nconst t = setInterval(() => { i++; console.log(i); if (i === 3) clearInterval(t); }, 1);')).out).toBe('1\n2\n3');
    const wrong = await run('const a = 1;\na = 2;');
    expect(plainJsError(wrong.error!)).toBe('Line 2. A box made with const cannot change. Make it with let.');
    expect(plainJsError((await run('const a = ;\n')).error!)).toMatch(/^Line 1\. JavaScript cannot read/);
    expect((await run('while (true) {}')).error?.kind).toBe('Endless');
  });
  it('gives every shape of loop and question the same result as without watching', async () => {
    const code = 'let s = "";\nfor (let i = 0; i < 3; i++) { s += i; }\nfor (let i = 0; i < 2; i++) s += "a";\nlet k = 3;\nwhile (k > 0) k--;\ndo { k++; } while (k < 2);\nif (k === 5) s += "x"; else if (k === 2) { s += "y"; } else s += "z";\nswitch (k) { case 2: s += "q"; break; default: s += "w"; }\nfor (const key in { a: 1 }) s += key;\nconst f = (x) => x * 2, g = [1, 2].map((v) => { return v + 1; });\nclass A { go() { return 1; } }\nconsole.log(s, f(4), g, new A().go());';
    const made = await run(code);
    expect(made.error).toBeNull();
    expect(made.out).toBe('012aayqa 8 [2,3] 1');
  });
  it('every JavaScript idea runs, and each step has something to say', async () => {
    for (const idea of LAB_EXAMPLES.javascript) {
      const made = await run(idea.code, Array.from({ length: 12 }, (_, i) => String(i + 1)));
      expect(made.error, idea.name).toBeNull();
      for (const line of story(made, idea.code)) expect(line, `${idea.name} ${line}`).toMatch(/^\d+: \S/);
    }
  }, 15_000);
});

describe('Python steps in plain words', () => {
  const step = (line: number, vars: Array<[string, string]>, out = '', more = {}) => ({ line, vars, out, ...more });
  it('explains a guessing game', () => {
    const code = 'secret = 7\nguess = 0\nwhile guess != secret:\n    guess = int(input("Guess: "))\n    if guess < secret:\n        print("Too small")\nprint("Yes")';
    const s: [string, string] = ['secret', '7'];
    const made = { robot: [], error: null, steps: [step(1, [s]), step(2, [s, ['guess', '0']]), step(3, [s, ['guess', '0']]), step(4, [s, ['guess', '3']], 'Guess: 3\n'), step(5, [s, ['guess', '3']], 'Guess: 3\n'), step(6, [s, ['guess', '3']], 'Guess: 3\nToo small\n'), step(3, [s, ['guess', '3']], 'Guess: 3\nToo small\n')] };
    expect(whyStep(made, 2, code)).toEqual(['Is guess (0) different from secret (7)? Yes.', 'So it does the lines inside one more time.']);
    expect(whyStep(made, 3, code)).toEqual(['It asks and waits. You typed the answer.', 'The answer comes as words, so it is turned into a number.', 'guess now holds 3.']);
    expect(whyStep(made, 4, code)[0]).toBe('Is guess (3) smaller than secret (7)? Yes.');
    expect(whyStep(made, 5, code)).toEqual(['It shows: Too small', 'That is the end of the lines inside, so it goes back up to line 3.']);
  });
  it('speaks for the robot, for def and for return', () => {
    const code = 'def side(far):\n    robot.forward(far)\n    return far * 2\nx = side(50)';
    const made = { error: null, robot: [{ do: 'move' as const, by: 50 }], steps: [step(1, []), step(4, [['far', '50']]), step(2, [['far', '50']], '', { did: 1 }), step(3, [['x', '100']], '', { did: 1, gives: '100' })] };
    expect(whyStep(made, 0, code)[0]).toBe('It only learns the name side now. The steps inside wait until the name is used.');
    expect(whyStep(made, 1, code)[0]).toContain('It goes to the steps of side, on line 1, with far = 50.');
    expect(whyStep(made, 2, code)[0]).toBe('The robot drives forward 50.');
    expect(whyStep(made, 3, code)[0]).toBe('It sends 100 back to the line that asked for it.');
  });
  it('leaves words in quotes alone and finds what a line holds', () => {
    expect(question('name == "name"', [['name', "'Ada'"]])).toBe('Is name (\'Ada\') the same as "name"?');
    expect(question('a > 1 and b', [['a', '3'], ['b', 'True']])).toBe('Is this true: a > 1 and b? With the values in it: 3 > 1 and True.');
    expect(holdsTo(['if a:', '    b', '', '    c', 'd'], 1, false)).toBe(4);
    expect(holdsTo(['if (a) {', '  b', '} else {', '  c', '}'], 1, true)).toBe(3);
    expect(holdsTo(['if (a) {', '  b', '} else {', '  c', '}'], 3, true)).toBe(5);
  });
});
