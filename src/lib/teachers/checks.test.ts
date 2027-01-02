import { describe, expect, it } from 'vitest';
import { checksProblem, trueOfAll } from './checks';
describe('what families may read about teachers', () => {
  const rows = [{ teacher_id: 'a', kind: 'identity' }, { teacher_id: 'a', kind: 'trained' }, { teacher_id: 'b', kind: 'identity' }];
  it('says only what is true of every teacher of the class', () => { expect(trueOfAll(['a', 'b'], rows)).toEqual(['We have seen their ID']); expect(trueOfAll(['a', 'c'], rows)).toEqual([]); });
  it('says nothing when there is no teacher yet', () => expect(trueOfAll([], rows)).toEqual([]));
  it('takes no check without its day, from the future, or twice', () => {
    const day = '2027-01-02', one = { kind: 'identity', done_on: day };
    expect(checksProblem([one], day)).toEqual({ checks: [{ ...one, note: '' }] });
    for (const bad of [[{ kind: 'identity' }], [{ ...one, done_on: '2027-01-03' }], [one, one], [{ ...one, kind: 'kind' }], 'x']) expect(checksProblem(bad, day)).toHaveProperty('problem');
  });
});
