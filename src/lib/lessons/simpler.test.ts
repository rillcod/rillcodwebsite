import { describe, expect, it } from 'vitest';
import { batches, faithful, numbered, partsToSimplify, readReply } from './simpler';

const long = 'A variable is a named place where the computer keeps a value for later use.';
describe('a lesson in simpler words', () => {
  it('leaves questions, code and home practice alone', () => {
    const parts = partsToSimplify([
      { type: 'heading', content: 'Variables' }, { type: 'text', content: long }, { type: 'quiz', question: `Which is right? ${long}`, options: ['a', 'b'] },
      { type: 'code', content: 'x = 1' }, { type: 'assignment-block', title: 'Do', instructions: long }, { type: 'callout', content: long },
    ], '');
    expect(parts.map((part) => part.title)).toEqual(['Variables', '']);
    expect(parts[0].words).toBe(long);
    expect(JSON.stringify(parts)).not.toContain('Which is right');
  });
  it('uses the notes when there are no pages', () => {
    expect(partsToSimplify([], `${long}\n\n${long}`)).toHaveLength(1);
    expect(partsToSimplify([], 'Short.')).toEqual([]);
  });
  it('refuses words that lose or invent a number', () => {
    expect(faithful('The city was started in 1897 by many people who came.', 'People came and started the city in 1897. They were many.')).toBe(true);
    expect(faithful('The city was started in 1897 by many people who came.', 'People came and started the city in 1987. They were many.')).toBe(false);
    expect(faithful('The city was started in 1897 by many people who came.', 'Many people came a long time ago and started the city.')).toBe(false);
    expect(faithful(long, 'No.')).toBe(false);
  });
  it('puts each part back in its own place', () => {
    const parts = [{ title: 'A', words: long }, { title: 'B', words: long }];
    expect(numbered(parts, [1])).toBe(`[[2]]\n${long}`);
    const found = readReply('[[2]] A variable is a name. The computer keeps something there.\n[[9]] Something that nobody asked for at all, truly.', parts, [0, 1]);
    expect([...found.keys()]).toEqual([1]);
  });
  it('sends a long lesson in pieces', () => {
    expect(batches(Array.from({ length: 5 }, () => ({ title: '', words: 'x'.repeat(1000) })))).toEqual([[0, 1], [2, 3], [4]]);
  });
});
