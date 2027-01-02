import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }));
import { carriesName, firstName, learnerLabel, signed, wordsProblem } from './reviews';
describe('a learner’s words on the website', () => {
  it('shows a class level and nothing that says who the child is', () => {
    expect([learnerLabel('JSS 2'), learnerLabel('basic 4'), learnerLabel('SS1'), learnerLabel('Testa’s class'), learnerLabel(null)]).toEqual(['JSS 2', 'Basic 4', 'SS 1', 'Rillcod learner', 'Rillcod learner']);
    expect(signed({ by: 'learner', name: 'JSS 2' })).toBe('Learner, JSS 2');
    expect(signed({ by: 'parent', name: 'Testa' })).toBe('Testa, parent');
  });
  it('finds the child’s own name in the words', () => {
    expect(carriesName('I am Testa and I love Scratch', 'TESTA LEARNER')).toBe(true);
    expect(carriesName('I love Scratch', 'Testa Learner')).toBe(false);
  });
});

describe('a parent’s words on the website', () => {
  const said = 'Testa loves the class. She built a quiz at home and showed her grandmother.';
  it('may be cut but never changed', () => {
    expect(wordsProblem(said, said)).toBeNull();
    expect(wordsProblem(said, '… loves the class. … built a quiz at home…')).toBeNull();
    expect(wordsProblem(said, 'Testa adores the class.')).toMatch(/stay theirs/);
    expect(wordsProblem(said, 'built a quiz … loves the class')).toMatch(/stay theirs/);
    expect(wordsProblem(said, '  ')).toBeTruthy();
  });
  it('carries a first name only', () => { expect(firstName('Mrs. Testa Parent')).toBe('Testa'); expect(firstName('Dr')).toBe(''); });
});
