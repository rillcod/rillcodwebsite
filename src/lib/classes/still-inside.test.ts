import { describe, expect, it } from 'vitest';
import { stillInside } from './still-inside';

const row = (student_id: string, status: string, started_at: string, ended_at: string | null = null) =>
  ({ student_id, class_id: 'c1', term_id: started_at < '2026-08' ? 't3' : 't1', status, started_at, ended_at, reinstated_at: null, updated_at: ended_at ?? started_at });

describe('who is still in a class', () => {
  it('does not count learners taken off the register, so the class can be put away', () => {
    const register = ['a', 'b'].flatMap((id) => [
      row(id, 'withdrawn', '2026-06-26', '2026-12-13'), row(id, 'withdrawn', '2026-08-08', '2026-12-13'),
    ]);
    expect(stillInside('c1', ['a', 'b'], register)).toEqual({ inside: [], notBack: ['a', 'b'] });
  });

  it('still counts learners on the register, brought back, or never on one', () => {
    const register = [
      row('a', 'active', '2026-09-10'),
      row('b', 'withdrawn', '2026-06-26', '2026-08-01'), row('b', 'active', '2026-09-12'),
      row('c', 'withdrawn', '2026-08-08', '2026-12-13'),
    ];
    expect(stillInside('c1', ['a', 'b', 'c', 'd'], register)).toEqual({ inside: ['a', 'b', 'd'], notBack: ['c'] });
  });
});
