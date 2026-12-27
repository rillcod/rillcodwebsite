import { beforeEach, describe, expect, it, vi } from 'vitest';

const release = vi.hoisted(() => vi.fn());
vi.mock('@/lib/academic/release-week-content', () => ({ releasePreparedWeek: release }));
import { freshDueDate, heldSlots, openTaughtWork, openWaitingTaughtWork, taughtNote } from './open-taught-week';

const now = new Date('2027-01-20T09:00:00Z');
const work = (week: number, extra = {}) => ({ id: `a${week}`, assignment_type: 'homework', due_date: '2027-01-15T00:00:00Z', curriculum_week_number: week, session_number: 1, ...extra });

function fakeDb(tables: Record<string, any>) {
  const moved: any[] = [];
  const db = {
    moved,
    from: (table: string) => {
      let change: any = null;
      const query: any = new Proxy({}, {
        get: (_target, key) => {
          if (key === 'then') return (done: any, fail: any) => Promise.resolve({ data: change ? null : tables[table] ?? [], error: null }).then(done, fail);
          return (...args: any[]) => {
            if (key === 'update') { change = args[0]; moved.push(change); }
            // Pages past the first are empty.
            if (key === 'range' && args[0] > 0) return Promise.resolve({ data: [], error: null });
            return query;
          };
        },
      });
      return query;
    },
  };
  return db;
}
const plan = { status: 'published', term_end: '2027-04-01', classes: { status: 'active' }, academic_offering_periods: null };

describe('a taught week opens its work', () => {
  beforeEach(() => { release.mockReset(); release.mockResolvedValue({ assignments_released: 2, lessons_released: 1 }); });

  it('opens the week, gives fresh time to late work, and says so', async () => {
    const db = fakeDb({ lesson_plans: plan, assignments: [work(3)], audit_logs: [] });
    const result = await openTaughtWork(db, 'p', [{ week: 3, session: 1 }], now);
    expect(release).toHaveBeenCalledTimes(1);
    expect(db.moved).toEqual([{ due_date: '2027-01-27T09:00:00.000Z' }]);
    expect(result.note).toBe('Learners can now see the work for Week 3.');
  });

  it('sends one lot of alerts when many weeks are ticked together', async () => {
    const db = fakeDb({ lesson_plans: plan, assignments: [work(1), work(2), work(3)], audit_logs: [] });
    await openTaughtWork(db, 'p', [3, 1, 2].map((week) => ({ week, session: 1 })), now);
    expect(release.mock.calls.map(([call]) => [call.week, call.notify])).toEqual([[1, false], [2, false], [3, true]]);
  });

  it('leaves a week a person closed, and a finished term', async () => {
    const closed = [{ action: 'hold_teaching_package', new_values: { week_number: 3, session_number: 1 } }];
    await openTaughtWork(fakeDb({ lesson_plans: plan, assignments: [work(3)], audit_logs: closed }), 'p', [{ week: 3, session: 1 }], now);
    await openTaughtWork(fakeDb({ lesson_plans: { ...plan, term_end: '2026-12-18' }, assignments: [work(3)], audit_logs: [] }), 'p', [{ week: 3, session: 1 }], now);
    expect(release).not.toHaveBeenCalled();
  });

  it('waits for work that is not ready, without losing the tick', async () => {
    release.mockResolvedValue({ error: 'Missing: slides' });
    const result = await openTaughtWork(fakeDb({ lesson_plans: plan, assignments: [work(3)], audit_logs: [] }), 'p', [{ week: 3, session: 1 }], now);
    expect(result.note).toBe('The work for Week 3 is still being prepared. It will open by itself when it is ready.');
  });

  it('tries again each day', async () => {
    const db = fakeDb({ lesson_plans: plan, assignments: [work(3)], audit_logs: [], class_lesson_delivery: [{ id: 'd', lesson_plan_id: 'p', week_number: 3, session_number: 1 }] });
    expect(await openWaitingTaughtWork(db, now)).toEqual({ opened: 1, waiting: 0 });
  });

  it('keeps small rules right', () => {
    expect(freshDueDate('2027-02-10T00:00:00Z', false, now)).toBeNull();
    expect(freshDueDate(null, false, now)).toBeNull();
    expect(freshDueDate('2027-01-01T00:00:00Z', true, now)).toBe('2027-02-03T09:00:00.000Z');
    const shared = { action: 'release_teaching_package', new_values: { week_number: 2, session_number: 1 } };
    const hold = { action: 'hold_teaching_package', new_values: { week_number: 2, session_number: 1 } };
    expect(heldSlots([shared, hold]).size).toBe(0);
    expect([...heldSlots([hold, shared])]).toEqual(['2:1']);
    expect(taughtNote([1, 2, 4].map((week) => ({ week, session: 1 })), [])).toContain('Weeks 1, 2 and 4');
  });
});
