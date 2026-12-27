import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
import { mayOpenOffice } from './list';
import { asPerson, parentLine } from './people';
import { tellReader } from './tell-reader';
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
  const db = (waiting: unknown[]) => {
    const insert = vi.fn(async () => ({ error: null }));
    const query: any = { select: () => query, eq: () => query, limit: async () => ({ data: waiting, error: null }), maybeSingle: async () => ({ data: { role: 'parent' } }), insert };
    return { from: () => query, insert };
  };
  it('is added once, and not again while it is unread', async () => {
    const first = db([]), again = db([{ id: 1 }]);
    await tellReader(first, { userId: 'mum', from: 'Mr Osahon', chatId: 'c' });
    await tellReader(again, { userId: 'mum', from: 'Mr Osahon', chatId: 'c' });
    expect(first.insert).toHaveBeenCalledWith(expect.objectContaining({ title: 'New message from Mr Osahon', action_url: '/dashboard/inbox?conversation=c' }));
    expect(again.insert).not.toHaveBeenCalled();
  });
});
