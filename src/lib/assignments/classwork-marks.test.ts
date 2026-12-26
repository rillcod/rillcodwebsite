import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bookMarkError, likelyWork, markOf, startOutOf, toBook, toRecord } from './classwork-marks';

const work = { id: 'a', title: 'Loops', max_points: 100 };

describe('marks from exercise books', () => {
  it('8 out of 10 is kept as 80 of 100 and comes back as 8', () => {
    expect(startOutOf(work)).toBe(10);
    expect(toRecord('8', 10, work)).toBe(80);
    expect(toBook(80, 10, work)).toBe('8');
    expect(startOutOf({ ...work, max_points: 20 })).toBe(20);
    for (const outOf of [5, 10, 15, 20, 50]) {
      for (let mark = 0; mark <= outOf; mark += 1) expect(toBook(toRecord(String(mark), outOf, work), outOf, work)).toBe(String(mark));
    }
  });

  it('an empty box is not a zero, and too many is refused', () => {
    expect(toRecord('', 10, work)).toBeNull();
    expect(toRecord('0', 10, work)).toBe(0);
    expect(toRecord('11', 10, work)).toBeNull();
    expect(bookMarkError('11', 10)).toBe('The most is 10.');
    expect(toBook(null, 10, work)).toBe('');
  });

  it('opens at the newest work already due', () => {
    const works = [{ id: '1', title: '', due_date: '2026-11-01' }, { id: '2', title: '', due_date: '2026-11-08' }, { id: '3', title: '', due_date: '2027-02-01' }];
    expect(likelyWork(works, Date.parse('2026-12-01'))).toBe('2');
    expect(likelyWork(works, Date.parse('2026-10-01'))).toBe('1');
    expect(likelyWork([])).toBe('');
  });

  it('finds a mark under either learner column', () => {
    expect(markOf([{ id: 'm', assignment_id: 'a', user_id: 'u', grade: 5 }], 'a', 'u')?.id).toBe('m');
  });

  it('typing in marks does not send every learner an email', () => {
    for (const file of ['src/app/api/assignments/[id]/grade/route.ts', 'src/app/api/assignment-submissions/[id]/route.ts']) {
      expect(readFileSync(file, 'utf8')).toContain('from_exercise_book');
    }
  });
});
