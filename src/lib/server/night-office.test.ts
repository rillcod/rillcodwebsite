import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
import { classesToPutAway, nightNote } from './night-office';

const terms = [{ start_date: '2026-09-01', end_date: '2026-12-20' }, { start_date: '2027-01-08', end_date: '2027-04-15' }];
const room = (id: string, extra = {}) => ({ id, name: id, status: 'active', created_at: '2026-07-01', ...extra });
const left = (class_id: string, student_id: string, ended_at = '2026-12-23') => ({ class_id, student_id, status: 'withdrawn', started_at: '2026-08-08', reinstated_at: null, ended_at });
const base = {
  classes: [room('empty'), room('busy')],
  attached: [{ id: 'a', class_id: 'empty' }, { id: 'b', class_id: 'busy' }],
  register: [left('empty', 'a'), { ...left('busy', 'b'), status: 'active', ended_at: null }],
  waiting: new Set<string>(), putAwayBefore: new Map<string, string>(), terms,
};
const names = (today: string, extra = {}) => classesToPutAway({ ...base, ...extra, today }).map((c) => c.id);

describe('empty classes put themselves away', () => {
  it('waits through the holiday and the first two weeks of term', () => {
    expect(names('2026-12-27')).toEqual([]);
    expect(names('2027-01-07')).toEqual([]);
    expect(names('2027-01-21')).toEqual([]);
    expect(names('2027-01-22')).toEqual(['empty']);
  });
  it('puts away in the holiday what already stood empty for two weeks of the term that ended', () => {
    expect(names('2026-12-28', { register: [left('empty', 'a', '2026-11-23'), base.register[1]] })).toEqual(['empty']);
    expect(names('2026-12-28', { register: [left('empty', 'a', '2026-12-10'), base.register[1]] })).toEqual([]);
  });
  it('keeps a class whose teacher is late, however long it takes', () => {
    const late = { class_id: 'empty', student_id: 'a', status: 'active', started_at: '2026-01-08', reinstated_at: null, ended_at: null };
    expect(names('2027-04-10', { register: [late, base.register[1]] })).toEqual([]);
  });
  it('counts from the last day anybody left', () => {
    expect(names('2027-02-10', { register: [left('empty', 'a', '2027-02-01'), base.register[1]] })).toEqual([]);
  });
  it('leaves new classes, planned classes and classes with names waiting', () => {
    expect(names('2027-02-10', { classes: [room('empty', { created_at: '2027-02-05' })] })).toEqual([]);
    expect(names('2027-02-10', { classes: [room('empty', { status: 'scheduled' })] })).toEqual([]);
    expect(names('2027-02-10', { waiting: new Set(['empty']) })).toEqual([]);
  });
  it('never puts away again a class somebody brought back, until people have come and gone', () => {
    const putAwayBefore = new Map([['empty', '2027-01-22T00:10:00Z']]);
    expect(names('2027-02-20', { putAwayBefore })).toEqual([]);
    expect(names('2027-03-20', { putAwayBefore, register: [left('empty', 'a', '2027-02-25'), base.register[1]] })).toEqual(['empty']);
  });
  it('counts a learner with no register line as being in the class', () => {
    expect(names('2027-02-10', { attached: [...base.attached, { id: 'new', class_id: 'empty' }] })).toEqual([]);
  });
});

describe('the morning note', () => {
  it('says nothing when nothing happened and nothing got worse', () => {
    expect(nightNote([], {}, {}, '2027-01-12')).toBeNull();
    expect(nightNote([], { papers: 4 }, { papers: 4 }, '2027-01-12')).toBeNull();
    expect(nightNote([], { papers: 3 }, { papers: 4 }, '2027-01-12')).toBeNull();
  });
  it('speaks when something was done, got worse, or is still waiting on a Monday', () => {
    expect(nightNote(['put away 1 empty class (X)'], {}, {}, '2027-01-12')).toBe('Done for you: put away 1 empty class (X). Nothing needs you.');
    expect(nightNote([], { papers: 5 }, { papers: 4 }, '2027-01-12')).toBe('Needs you: 5 exam papers have waited over a week for marking.');
    expect(nightNote([], { noClass: 1 }, { noClass: 1 }, '2027-01-11')).toBe('Needs you: 1 learner has no class.');
  });
});
