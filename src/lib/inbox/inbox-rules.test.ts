import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
const push = vi.hoisted(() => vi.fn(async () => ({ sent: 0, deleted: 0 })));
vi.mock('@/lib/push', () => ({ sendPushNotification: push }));
import { mayOpenOffice } from './list';
import { asPerson, parentLine } from './people';
import { startsNewWait } from '@/lib/communication/cases';
import { tellOffice, tellReader } from './tell-reader';
import { seatIn } from './threads';
import { chatPhone } from './types';

const who = (id: string, role: string, school_id: string | null = null) => ({ id, role, school_id }) as any;

describe('who may open an office chat', () => {
  const chat = { portal_user_id: 'mum', assigned_staff_id: 'teacher' };
  it('is open to its owner, the office, whoever answers it, and the child’s own school', () => {
    expect(mayOpenOffice(who('mum', 'parent'), chat, 's1')).toBe(true);
    expect(mayOpenOffice(who('boss', 'admin'), chat, 's1')).toBe(true);
    expect(mayOpenOffice(who('teacher', 'teacher', 's1'), chat, 's1')).toBe(true);
    expect(mayOpenOffice(who('sch', 'school', 's1'), chat, 's1')).toBe(true);
  });
  it('is closed to another parent, another teacher and another school', () => {
    expect(mayOpenOffice(who('dad', 'parent'), chat, 's1')).toBe(false);
    expect(mayOpenOffice(who('t2', 'teacher', 's1'), chat, 's1')).toBe(false);
    expect(mayOpenOffice(who('sch2', 'school', 's2'), chat, 's1')).toBe(false);
    expect(mayOpenOffice(who('sch', 'school', 's1'), { portal_user_id: null, assigned_staff_id: null }, null)).toBe(false);
    expect(mayOpenOffice(who('sch', 'school', null), chat, null)).toBe(false);
  });
});

describe('a seat in a private chat', () => {
  const thread = { id: 'x', teacher_id: 't', parent_id: 'mum', student_id: 'kid' };
  it('lets the two people write, and the office and the child’s school only look', () => {
    expect(seatIn('parent', thread, who('mum', 'parent'))).toBe('member');
    expect(seatIn('parent', thread, who('t', 'teacher'))).toBe('member');
    expect(seatIn('parent', thread, who('a', 'admin'))).toBe('watching');
    expect(seatIn('parent', thread, who('s', 'school', 's1'), 's1')).toBe('watching');
    expect(seatIn('parent', thread, who('s', 'school', 's2'), 's1')).toBeNull();
  });
  it('does not let the child into the parent’s chat, or anybody else', () => {
    expect(seatIn('parent', thread, who('kid', 'student'))).toBeNull();
    expect(seatIn('student', thread, who('mum', 'parent'))).toBeNull();
    expect(seatIn('school', { id: 'x', teacher_id: 't', school_id: 's1' }, who('o', 'school', 's2'))).toBeNull();
  });
});

describe('what people see of each other', () => {
  const teacher = { id: 't', full_name: 'Mr Osahon', role: 'teacher', school_id: 's', school_name: 'Gabus', section_class: null, phone: '0803', email: 'o@x.com' };
  it('never gives a learner or parent a phone number or email', () => {
    for (const role of ['student', 'parent']) expect(Object.keys(asPerson(teacher, who('k', role)))).not.toEqual(expect.arrayContaining(['phone', 'email']));
    expect(asPerson(teacher, who('k', 'student')).phone).toBeUndefined();
    expect(asPerson(teacher, who('a', 'admin')).phone).toBe('0803');
  });
  it('names the children of a parent', () => {
    expect(parentLine(['Ada', 'Bayo'])).toBe('Parent of Ada and Bayo');
    expect(parentLine(['Ada', 'Bayo', 'Chi'])).toBe('Parent of Ada and 2 more');
  });
});

it('reads every way of writing one Nigerian number as the same number', () => {
  for (const typed of ['0803 123 4567', '+234 803 123 4567', '2348031234567']) expect(chatPhone(typed)).toBe('2348031234567');
  expect(chatPhone('12345')).toBeNull();
});

describe('one line in the bell', () => {
  const db = (waiting: unknown[], people: unknown[] = []) => {
    const insert = vi.fn(async () => ({ error: null }));
    const read = vi.fn(async () => ({ error: null }));
    const query: any = {
      select: () => query, eq: () => query, neq: async () => ({ data: people, error: null }), order: () => query,
      limit: async () => ({ data: waiting, error: null }), maybeSingle: async () => ({ data: { role: 'parent' } }), insert, update: () => ({ in: read }),
    };
    return { from: () => query, insert, read };
  };
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
  const tell = (to: any) => tellReader(to, { userId: 'mum', from: 'Mr Osahon', chatId: 'c' });

  it('is added with a phone alert, and not again for messages sent close together', async () => {
    const first = db([]), again = db([{ id: 1, created_at: ago(2) }]);
    push.mockClear();
    await tell(first); await tell(again);
    expect(first.insert).toHaveBeenCalledWith(expect.objectContaining({ title: 'New message from Mr Osahon', action_url: '/dashboard/inbox?conversation=c' }));
    expect(again.insert).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledTimes(1);
  });
  it('moves to the top when an old line was never opened, and never becomes two', async () => {
    const old = db([{ id: 1, created_at: ago(3000) }]);
    await tell(old);
    expect(old.insert).toHaveBeenCalledTimes(1);
    expect(old.read).toHaveBeenCalledWith('id', [1]);
  });
  it('reaches everybody in the office, but not the writer', async () => {
    const office = db([], [{ id: 'a' }, { id: 'b' }, { id: 'me' }]);
    await tellOffice(office, { from: 'Ada', chatId: 'c', writerId: 'me' });
    expect(office.insert).toHaveBeenCalledTimes(2);
    expect(office.insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'a', action_url: '/dashboard/office?workspace=inbox&section=chats&conversation=c' }));
  });
});

it('starts the clock again when somebody writes on an old request', () => {
  const now = new Date('2026-12-28T00:44:00Z');
  expect(startsNewWait({ status: 'open', last_inbound_at: '2026-07-31T14:48:00Z' }, now)).toBe(true);
  expect(startsNewWait({ status: 'pending_customer', last_inbound_at: '2026-12-27T10:00:00Z' }, now)).toBe(true);
  expect(startsNewWait({ status: 'open', last_inbound_at: '2026-12-27T10:00:00Z' }, now)).toBe(false);
});
