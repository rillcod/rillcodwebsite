import { describe, expect, it } from 'vitest';
import { stepGrade } from './ClassCheck';

describe('moving a class up or down', () => {
  it('goes one class, across Primary and Junior', () => {
    expect(stepGrade('Basic 1', 1)).toBe('Basic 2');
    expect(stepGrade('Basic 6', 1)).toBe('JSS 1');
    expect(stepGrade('JSS 1', -1)).toBe('Basic 6');
  });
  it('stays at the ends, and never guesses an unknown class', () => {
    expect(stepGrade('SS 3', 1)).toBe('SS 3');
    expect(stepGrade('', 1)).toBe('');
  });
});
