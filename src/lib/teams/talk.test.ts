import { describe, expect, it } from 'vitest';
import { asLines, helperTurn, mergeLines, talkOf } from './talk';

const at = '2027-01-08T15:00:00.000Z', start = Date.parse(at);
const row = { id: 's', status: 'live', scheduled_at: at, duration_minutes: 20, host_seen_at: at };

describe('a live talk', () => {
  it('is open only while a teacher is looking, and ends by itself', () => {
    expect(talkOf({ ...row, status: 'scheduled' }, start)?.state).toBe('planned');
    expect(talkOf(row, start + 60_000)?.state).toBe('open');
    expect(talkOf(row, start + 5 * 60_000)?.state).toBe('away');
    expect(talkOf({ ...row, host_seen_at: new Date(start + 19 * 60_000).toISOString() }, start + 20 * 60_000)?.state).toBe('over');
    expect(talkOf({ ...row, host_seen_at: null }, start)?.state).toBe('away');
    expect(talkOf(null, start)).toBeNull();
  });
  it('lets the helper ask when a team is quiet, and never twice in a row', () => {
    const said = (kind: string, after: number) => ({ kind, shown_at: new Date(start + after).toISOString() });
    expect(helperTurn([], at, start + 30_000)).toBeNull();
    expect(helperTurn([], at, start + 80_000)).toBe(0);
    expect(helperTurn([said('helper', 0)], at, start + 500_000)).toBeNull();
    expect(helperTurn([said('helper', 0), said('learner', 10_000)], at, start + 100_000)).toBe(1);
    expect(helperTurn([{ kind: 'helper', shown_at: null }], at, start + 500_000)).toBeNull();
  });
  it('adds new words once, and drops what a teacher took away', () => {
    const one = { id: '1', words: 'Hello', at }, two = { id: '2', words: 'Hi', at: '2027-01-08T15:00:05.000Z' };
    expect(mergeLines([one], [one, two]).map((line) => line.id)).toEqual(['1', '2']);
    expect(mergeLines([one, two], [{ ...one, words: '' }]).map((line) => line.id)).toEqual(['2']);
  });
  it('shows children by a short name only', () => {
    const lines = asLines([{ id: '1', student_id: 'aaa', kind: 'learner', words: 'Hi', shown_at: at }, { id: '2', student_id: null, kind: 'helper', words: 'Why?', shown_at: at }], [{ id: 'aaa', name: 'Testa Learner' }], 'aaa');
    expect(lines.map((line) => [line.name, line.mine])).toEqual([['Testa L.', true], ['Helper', false]]);
  });
});
