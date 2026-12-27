import { describe, expect, it } from 'vitest';
import { betterWording } from './plan-wording';

const week = (n: number, topic: string, note: string, over: object = {}) => ({ week: n, topic, note, ...over });
const run = (weeks: any[], newer: any[], used: number[] = []) => betterWording({ weeks, newer, termStart: '2027-01-11', today: '2027-01-20', used: new Set(used) });

describe('better wording for weeks still ahead', () => {
  it('takes the newer writing when the topic is the same', () => {
    const out = run([week(3, 'Score:  Make a Mango Game', 'old')], [week(3, 'score: make a mango game', 'new')]);
    expect(out.changed).toEqual([3]);
    expect(out.weeks[0].note).toBe('new');
  });
  it('never swaps in another topic', () => {
    const out = run([week(3, 'Loops', 'old')], [week(3, 'Lists', 'new')]);
    expect(out.changed).toEqual([]);
    expect(out.weeks[0].topic).toBe('Loops');
  });
  it('leaves this week, past weeks, taught weeks and the teacher’s own weeks alone', () => {
    const old = [week(1, 'A', 'old'), week(2, 'B', 'old'), week(4, 'D', 'old'), week(5, 'E', 'old', { is_customized: true })];
    const fresh = [week(1, 'A', 'new'), week(2, 'B', 'new'), week(4, 'D', 'new'), week(5, 'E', 'new')];
    expect(run(old, fresh, [4])).toEqual({ weeks: old, changed: [] });
  });
  it('does nothing without a start date', () => {
    expect(betterWording({ weeks: [week(9, 'A', 'old')], newer: [week(9, 'A', 'new')], termStart: null, today: '2027-01-20', used: new Set() }).changed).toEqual([]);
  });
});
