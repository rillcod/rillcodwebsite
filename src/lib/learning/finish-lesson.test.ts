import { describe, expect, it } from 'vitest';
import { leastMinutes, notYet } from './finish-lesson';

const now = Date.parse('2027-01-12T10:00:00Z');
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
const blocks = Array.from({ length: 6 }, () => ({ type: 'quiz', question: 'word '.repeat(100) }));
const lesson = { blocks, notes: null };

describe('finishing a lesson', () => {
  it('needs the lesson to have been open for long enough', () => {
    expect(leastMinutes(blocks, null)).toBe(3);
    expect(leastMinutes([], 'x '.repeat(9000))).toBe(8);
    expect(notYet(null, lesson, now)).toMatch(/Read the lesson first/);
    expect(notYet({ openedAt: ago(1), percent: 90 }, lesson, now)).toMatch(/in 2 minutes/);
  });
  it('needs the parts to have been opened', () => {
    expect(notYet({ openedAt: ago(20), percent: 0 }, lesson, now)).toMatch(/jumped over/);
    expect(notYet({ openedAt: ago(20), percent: 83 }, lesson, now)).toBeNull();
    expect(notYet({ openedAt: ago(20), percent: 0 }, { blocks: [], notes: 'short' }, now)).toBeNull();
  });
});
