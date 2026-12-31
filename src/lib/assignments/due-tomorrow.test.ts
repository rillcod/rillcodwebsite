import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ tables: {} as Record<string, any[]>, filters: [] as string[], sent: [] as any[], push: vi.fn(async () => ({ sent: 1 })) }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({
  from: (table: string) => {
    const tests: Array<(row: any) => boolean> = [];
    const q: any = {
      select: () => q, order: () => q, range: () => q, limit: () => q, or: () => q,
      eq: (k: string, v: any) => { h.filters.push(`${table}.${k}`); tests.push((r) => r[k] === v); return q; },
      in: (k: string, v: any[]) => { tests.push((r) => v.includes(r[k])); return q; },
      gte: (k: string, v: any) => { tests.push((r) => r[k] >= v); return q; },
      lte: (k: string, v: any) => { tests.push((r) => r[k] <= v); return q; },
      maybeSingle: async () => ({ data: (h.tables[table] ?? []).find((r) => tests.every((t) => t(r))) ?? null, error: null }),
      then: (ok: any) => Promise.resolve({ data: (h.tables[table] ?? []).filter((r) => tests.every((t) => t(r))), error: null }).then(ok),
    };
    return q;
  },
}) }));
vi.mock('@/lib/supabase/fetch-all-rows', () => ({ allRows: (q: any) => q }));
vi.mock('@/lib/academic/standing', () => ({ onlyHere: async (_: any, list: any[]) => list }));
vi.mock('@/lib/programmes/places', () => ({ learnerInClass: async () => true }));
vi.mock('@/lib/cbt/visibility', () => ({ loadCbtStudentProfile: async (_: any, id: string) => ({ id }), cbtViews: async (_: any, p: any) => [p.id], cbtExamOpenTo: (exam: any, views: string[]) => !exam.metadata?.closedTo?.includes(views[0]) }));
vi.mock('@/lib/push', () => ({ sendPushNotification: h.push }));
vi.mock('@/lib/operations/dead-letter', () => ({ recordDeadLetter: vi.fn() }));
vi.mock('@/lib/assignments/session', () => ({ resolveAssignmentTermId: async () => 'term', matchesAssignmentSession: (a: any, b: any) => !a || a === b }));
vi.mock('@/lib/notifications/deliver-once', () => ({ notificationKey: vi.fn(), deliverNotificationsOnce: async (_: any, rows: any[], source: any) => {
  h.sent.push(...rows.map((r) => ({ ...r, source })));
  return { error: null, createdUserIds: rows.map((r) => r.user_id) };
} }));

import { examHour, remindAssignmentsDueTomorrow, remindExamsTomorrow, tomorrowInNigeria } from './notifications';

const now = new Date('2027-01-20T05:00:00Z');
const learner = (id: string, class_id: string) => ({ id, full_name: id, email: `${id}@rillcod.com`, class_id, role: 'student', is_active: true });
const work = (over = {}) => ({ id: 'w', title: 'Loops', assignment_type: 'homework', due_date: '2027-01-21T16:00:00.000Z', class_id: 'A', course_id: null, program_id: null, metadata: null, term_id: 'term', is_active: true, ...over });

describe('work due tomorrow', () => {
  beforeEach(() => {
    h.sent.length = 0; h.push.mockClear();
    h.tables = { assignments: [work()], portal_users: [learner('one', 'A'), learner('two', 'A'), learner('other-class', 'B')], assignment_submissions: [], class_term_rosters: [] };
  });

  it('tells only the class the work is for, in the app and on the phone', async () => {
    expect(await remindAssignmentsDueTomorrow(now)).toEqual({ assignments: 1, reminded: 2, failed: 0 });
    expect(h.sent.map((r) => r.user_id)).toEqual(['one', 'two']);
    expect(h.sent[0]).toMatchObject({ action_url: '/dashboard/assignments/w', source: { sourceType: 'assignment_reminder', sourceId: 'w' } });
    expect(h.push).toHaveBeenCalledTimes(2);
  });

  it('leaves alone whoever has handed in, but not one asked to correct it', async () => {
    h.tables.assignment_submissions = [{ assignment_id: 'w', portal_user_id: 'one', status: 'submitted' }, { assignment_id: 'w', portal_user_id: 'two', status: 'returned_for_revision' }];
    await remindAssignmentsDueTomorrow(now);
    expect(h.sent.map((r) => r.user_id)).toEqual(['two']);
  });

  it('says nothing about closed work, another term, or another day', async () => {
    h.tables.assignments = [work({ is_active: false }), work({ term_id: 'old' }), work({ due_date: '2027-01-22T16:00:00.000Z' })];
    expect((await remindAssignmentsDueTomorrow(now)).reminded).toBe(0);
  });

  it('counts tomorrow by the Nigerian day', () => {
    expect(tomorrowInNigeria(new Date('2027-01-20T23:30:00Z'))).toEqual({ from: '2027-01-21T23:00:00.000Z', to: '2027-01-22T22:59:59.999Z' });
  });
});

describe('an exam tomorrow', () => {
  const exam = (over = {}) => ({ id: 'x', title: 'Python test', is_active: true, start_date: '2027-01-21T09:00:00.000Z', class_id: 'A', course_id: null, program_id: null, school_id: null, metadata: {}, ...over });
  beforeEach(() => {
    h.sent.length = 0; h.push.mockClear();
    h.tables = { cbt_exams: [exam()], cbt_sessions: [], portal_users: [learner('one', 'A'), learner('two', 'A'), learner('other-class', 'B')], class_term_rosters: [] };
  });

  it('tells the class, with the Nigerian time', async () => {
    expect(await remindExamsTomorrow(now)).toEqual({ exams: 1, reminded: 2, failed: 0 });
    expect(h.sent[0].message).toBe('"Python test" is tomorrow at 10am. Look over your lessons today.');
    expect(h.sent.map((r) => r.user_id)).toEqual(['one', 'two']);
    expect(examHour('2027-01-20T23:00:00Z')).toBe('');
  });

  it('leaves out whoever sat it or may not sit it', async () => {
    h.tables.cbt_sessions = [{ exam_id: 'x', user_id: 'one' }];
    h.tables.cbt_exams = [exam({ metadata: { closedTo: ['two'] } })];
    expect((await remindExamsTomorrow(now)).reminded).toBe(0);
  });

  it('says nothing about a closed exam, a school paper or an exam with no date', async () => {
    h.tables.cbt_exams = [exam({ is_active: false }), exam({ metadata: { host_assessment: true } }), exam({ start_date: null })];
    expect((await remindExamsTomorrow(now)).exams).toBe(0);
  });
});
