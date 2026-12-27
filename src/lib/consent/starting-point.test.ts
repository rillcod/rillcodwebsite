import { describe, expect, it } from 'vitest';
import { startingPoint } from './starting-point';

describe('where a child starts', () => {
  it('gives no level until every question is answered', () => {
    expect(startingPoint({})).toBeNull();
    expect(startingPoint({ reading: 'yes', computer: 'yes' })).toBeNull();
  });
  it('starts a new child from the beginning and tells the teacher what helps', () => {
    const start = startingPoint({ reading: 'no', computer: 'no', coding: 'no' }, false)!;
    expect(start.level).toBe(1);
    expect(start.tips).toHaveLength(3);
  });
  it('gives the harder tasks only to a child who can read and has coded', () => {
    expect(startingPoint({ reading: 'yes', computer: 'help', coding: 'yes' })!.level).toBe(2);
    expect(startingPoint({ reading: 'yes', computer: 'yes', coding: 'help' })!.level).toBe(2);
    expect(startingPoint({ reading: 'help', computer: 'yes', coding: 'yes' })!.level).toBe(1);
  });
});
