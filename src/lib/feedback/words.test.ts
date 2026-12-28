import { describe, expect, it } from 'vitest';
import { subjectFrom } from './words';

describe('the subject of a message', () => {
  it('is its first line or sentence', () => {
    expect(subjectFrom('Ada has no login. Please help.')).toBe('Ada has no login.');
    expect(subjectFrom('  Hello\nMore')).toBe('Hello');
  });
  it('is cut at a word', () => {
    const cut = subjectFrom('word '.repeat(40));
    expect(cut.length).toBeLessThanOrEqual(81);
    expect(cut.endsWith('word…')).toBe(true);
  });
});
