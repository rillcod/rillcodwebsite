import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));
import { askFirst, whoToAsk } from './TeachersWaiting';
import { paceOf, waitingFor } from './TeacherAccountabilityPanel';

const t = { to_check: 0, missing: 0, drafts: 0, days_since_active: 1 as number | null, true_students: 10 };
describe('how a teacher is doing', () => {
  it('puts every teacher in one place, from recorded facts', () => {
    expect(paceOf(t)).toBe('done');
    expect(paceOf({ ...t, drafts: 81 })).toBe('working');
    expect(paceOf({ ...t, drafts: 81, days_since_active: 13 })).toBe('quiet');
    expect(paceOf({ ...t, true_students: 0, to_check: 91, days_since_active: null })).toBe('quiet');
    // Away with nothing waiting is not behind.
    expect(paceOf({ ...t, days_since_active: 40 })).toBe('done');
    expect(paceOf({ ...t, true_students: 0 })).toBe('idle');
  });
  it('names what is waiting, and nothing that is not', () => {
    expect(waitingFor({ ...t, drafts: 1, missing: 2, attendance_days_14d: 0, classes_without_content: 0 }))
      .toEqual(['2 learners with no result', '1 result written but not published', 'no register marked in the last 14 days']);
  });
  it('counts past weeks of the scheme that nobody ticked, and classes with no topics', () => {
    expect(paceOf({ ...t, weeks_open: 8 })).toBe('working');
    expect(paceOf({ ...t, classes_without_topics: 1 })).toBe('working');
    expect(waitingFor({ ...t, weeks_open: 8, classes_without_topics: 1 }, true)).toEqual(['8 past weeks of the scheme not ticked as taught', '1 class with no topics for the term']);
  });
  it('asks for no register in the holiday', () => {
    expect(waitingFor({ ...t, attendance_days_14d: 0 }, true)).toEqual([]);
  });
  it('puts whoever went quiet first, then the most work, and leaves out who has finished', () => {
    const one = { id: '', here: 1, check: 0, published: 0, waiting: 0, none: 0, fresh: 0, days: 0 as number | null, phone: null, reminded: null };
    const list = [{ ...one, name: 'Busy', none: 90 }, { ...one, name: 'Small', check: 2 }, { ...one, name: 'Quiet', check: 5, days: 30 }, { ...one, name: 'Done' }];
    expect(whoToAsk(list).map((x) => x.name)).toEqual(['Quiet', 'Busy', 'Small']);
  });
  it('asks first for what is already written, then who is here, then the writing', () => {
    expect(askFirst({ waiting: 1, check: 5, none: 9 })).toBe('Publish the 1 result already written.');
    expect(askFirst({ waiting: 0, check: 5, none: 9 })).toBe('Say which of the 5 learners from last session are still here.');
    expect(askFirst({ waiting: 0, check: 0, none: 9 })).toBe('Write the results for 9 learners.');
  });
});
