import { describe, expect, it } from 'vitest';
import { askIfStillHere, sayNames } from './returning-words';

describe('asking about learners from last session', () => {
  it('names people instead of only counting them', () => {
    expect(sayNames([])).toBe('');
    expect(sayNames(['Ada Obi'])).toBe('Ada Obi');
    expect(sayNames(['Ada Obi', 'Bola Ade'])).toBe('Ada Obi and Bola Ade');
    expect(sayNames(['Ada Obi', 'Bola Ade', 'Chidi Eze'])).toBe('Ada Obi, Bola Ade and 1 other');
    expect(sayNames(['A', 'B', 'C', 'D'])).toBe('A, B and 2 others');
  });
  it('says which session they come from and which one is asked about', () => {
    const one = askIfStillHere(['Ada Obi'], '2025/2026', '2026/2027');
    expect(`${one.known} ${one.ask}`).toBe('Ada Obi was in this class last session (2025/2026). Is this learner still in it for 2026/2027?');
    expect(askIfStillHere(['Ada Obi', 'Bola Ade'], null, '2026/2027').known).toBe('Ada Obi and Bola Ade were in this class last session.');
  });
});
