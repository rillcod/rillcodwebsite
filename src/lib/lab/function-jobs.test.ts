import { describe, expect, it } from 'vitest';
import { functionJobs } from './function-jobs';

const names = (line: string, code?: string) => functionJobs(line, code).map((one) => one.name);

describe('what each function on a line does', () => {
  it('goes from the inside out, the way Python does it', () => {
    expect(names('age = int(input("Your age? "))')).toEqual(['input', 'int']);
    expect(names('print(len(friends))')).toEqual(['len', 'print']);
    expect(functionJobs('names.append(who)')).toEqual([{ name: 'append', job: 'adds one more to the end' }]);
  });
  it('does not read words in quotes or notes as code', () => {
    expect(names('print("use len(x) here")  # then sum(x)')).toEqual(['print']);
    expect(names("print('it\\'s max(1)')")).toEqual(['print']);
  });
  it('knows the functions the learner wrote, and never guesses at others', () => {
    expect(functionJobs('greet("Ada")', 'x = 1\ndef greet(name):\n    print(name)')).toEqual([{ name: 'greet', job: 'does the steps you wrote on line 2' }]);
    expect(names('mystery(3)')).toEqual([]);
    expect(names('x.constructor(1)')).toEqual([]);
    expect(names('constructor(1)')).toEqual([]);
    expect(names('def greet(name):')).toEqual([]);
  });
});
