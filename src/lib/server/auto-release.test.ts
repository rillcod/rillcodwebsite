import { describe, expect, it } from 'vitest';
import { autoStep } from './auto-release';

const row = (over: object = {}) => ({ year: 1, term: 2, label: 'Part 2', written: 10, released: 0, state: 'new', past: false, topics: [], details: 0, ...over }) as any;
const now = Date.parse('2026-12-28T06:00:00Z');
const ask = (over: any = {}, overview: any = {}) => autoStep({
  overview: { step: 'release', starts: '2027-01-08', running: false, term: 2, rows: [row()], ...overview },
  releasedBefore: true, mustFix: 0, hash: 'a', kept: {}, today: '2026-12-28', now, ...over,
});

describe('a finished course goes out by itself', () => {
  it('gives a day of notice, then releases', () => {
    expect(ask()).toBe('announce');
    expect(ask({ kept: { hash: 'a', at: '2026-12-28T00:00:00Z' } })).toBe('wait');
    expect(ask({ kept: { hash: 'a', at: '2026-12-27T06:00:00Z' } })).toBe('release');
  });
  it('starts the day again when the writing changes', () => {
    expect(ask({ kept: { hash: 'old', at: '2026-12-20T06:00:00Z' } })).toBe('announce');
  });
  it('leaves a new course and a held course to a person', () => {
    expect(ask({ releasedBefore: false })).toBe('first');
    expect(ask({ kept: { held: true, hash: 'a', at: '2026-12-20T06:00:00Z' } })).toBe('held');
  });
  it('never sends an unfinished course', () => {
    expect(ask({ mustFix: 1 })).toBe('mend');
    expect(ask({}, { rows: [row({ written: 3 })] })).toBe('mend');
    expect(ask({}, { rows: [row({ written: 8, released: 10, state: 'changed' })] })).toBe('mend');
    expect(ask({}, { step: 'missing' })).toBe('nothing');
  });
  it('waits until the term is near, and does nothing when schools have it all', () => {
    expect(ask({}, { starts: '2027-04-26' })).toBe('later');
    expect(ask({}, { step: 'done' })).toBe('nothing');
  });
  it('helps at once when a running term has no topics', () => {
    expect(ask({}, { starts: '2026-12-01', running: true })).toBe('announce');
  });
});
