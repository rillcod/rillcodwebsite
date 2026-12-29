import { describe, expect, it } from 'vitest';
import { bagNotes, nextForSchool, orderSchools, wallNotices, type SchoolLine } from './school-lines';

const line = (over: Partial<SchoolLine> = {}): SchoolLine => ({ id: 's', name: 'Regila School', code: 'REG', learners: 20, reached: 8, parents: 7, inNow: 0, group: false, join: null, asked: 0, ...over });

describe('the one thing to do next for a school', () => {
  it('goes from an answer that is waiting, to numbers, to the group', () => {
    expect(nextForSchool(line({ asked: 1 }))).toEqual({ key: 'yes', says: '1 parent gave a number. Say yes or no.' });
    expect(nextForSchool(line({ reached: 0, parents: 0 })).key).toBe('invite');
    expect(nextForSchool(line())).toEqual({ key: 'make', says: 'Make the group with 7 parents.' });
    expect(nextForSchool(line({ group: true, inNow: 5 })).says).toBe('Add 2 parents to the group.');
    expect(nextForSchool(line({ group: true, inNow: 7 })).says).toBe('Send the invite for the 12 with no number.');
    expect(nextForSchool(line({ group: true, inNow: 9, reached: 20 })).key).toBe('done');
  });
  it('puts a waiting parent first, then the school missing most', () => {
    expect(orderSchools([line({ id: 'a', reached: 19 }), line({ id: 'b', reached: 0 }), line({ id: 'c', asked: 2 })]).map((s) => s.id)).toEqual(['c', 'b', 'a']);
  });
});
describe('papers', () => {
  const one = { name: 'Hill & <Vale>', square: 'data:image/png;base64,x', address: 'rillcod.com/join/HIL', kind: 'school' as const };
  it('gives each school its own page and never lets a name break it', () => {
    const html = wallNotices([one, { ...one, name: 'Regila' }], '/logo.png');
    expect(html.match(/<section>/g)).toHaveLength(2);
    expect(html).toContain('Hill &amp; &lt;Vale&gt;');
    expect(bagNotes(one).match(/class="n"/g)).toHaveLength(5);
  });
});
