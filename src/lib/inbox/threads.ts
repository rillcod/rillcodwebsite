import { callerSchools, childrenOf, peopleFor, type InboxCaller } from './people';
import type { ChatMessage, PrivateKind } from './types';
import { chatPhone } from './types';

/** The three kinds of chat between two people. Same rules for each; only the table names differ. */
export const TABLES = {
  parent: { threads: 'parent_teacher_threads', messages: 'parent_teacher_messages', link: 'thread_id', at: 'sent_at' },
  student: { threads: 'student_teacher_threads', messages: 'student_teacher_messages', link: 'thread_id', at: 'sent_at' },
  school: { threads: 'school_teacher_conversations', messages: 'school_teacher_messages', link: 'conversation_id', at: 'created_at' },
} as const;

export type Thread = { id: string; teacher_id: string; parent_id?: string; student_id?: string; school_id?: string };
export type Seat = 'member' | 'watching' | null;

/** Is this the caller's own chat, one they may look at, or neither? */
export function seatIn(kind: PrivateKind, thread: Thread, caller: Pick<InboxCaller, 'id' | 'role' | 'school_id'>, learnerSchoolId?: string | null): Seat {
  if (thread.teacher_id === caller.id) return 'member';
  if (kind === 'parent' && thread.parent_id === caller.id) return 'member';
  if (kind === 'student' && thread.student_id === caller.id) return 'member';
  if (kind === 'school' && caller.role === 'school' && !!caller.school_id && thread.school_id === caller.school_id) return 'member';
  if (caller.role === 'admin') return 'watching';
  // A school may look on where its own learner is spoken to.
  if (caller.role === 'school' && kind !== 'school' && !!caller.school_id && learnerSchoolId === caller.school_id) return 'watching';
  return null;
}

export async function openThread(db: any, caller: InboxCaller, kind: PrivateKind, id: string): Promise<{ thread: Thread; seat: Exclude<Seat, null> } | null> {
  const { data: thread, error } = await db.from(TABLES[kind].threads).select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!thread) return null;
  let learnerSchool: string | null = null;
  if (caller.role === 'school' && thread.student_id) {
    const { data } = await db.from('portal_users').select('school_id').eq('id', thread.student_id).maybeSingle();
    learnerSchool = data?.school_id ?? null;
  }
  const seat = seatIn(kind, thread, caller, learnerSchool);
  return seat ? { thread, seat } : null;
}

/** The newest messages, oldest first. Looking on never marks somebody else's message as read. */
export async function threadMessages(db: any, caller: InboxCaller, kind: PrivateKind, id: string, seat: Seat): Promise<ChatMessage[]> {
  const table = TABLES[kind];
  const { data, error } = await db.from(table.messages).select('*').eq(table.link, id).order(table.at, { ascending: false }).limit(200);
  if (error) throw error;
  const rows = (data ?? []).reverse();
  if (seat === 'member' && rows.some((row: any) => !row.is_read && row.sender_id !== caller.id)) {
    await db.from(table.messages).update({ is_read: true }).eq(table.link, id).neq('sender_id', caller.id).eq('is_read', false);
  }
  const senders = [...new Set(rows.map((row: any) => row.sender_id))];
  const { data: people } = senders.length ? await db.from('portal_users').select('id, full_name').in('id', senders) : { data: [] };
  const names = new Map((people ?? []).map((row: any) => [row.id, row.full_name]));
  return rows.map((row: any) => ({
    id: row.id, mine: row.sender_id === caller.id, from: (names.get(row.sender_id) as string) ?? null,
    body: row.body, at: row[table.at], state: row.is_read ? 'seen' : 'app',
  }));
}

type Opened = { kind: 'office' | PrivateKind; id: string };
const same = (error: any) => error?.code === '23505';

async function findOrAdd(db: any, table: string, key: Record<string, string>, extra: Record<string, unknown> = {}): Promise<string> {
  const find = () => { let query = db.from(table).select('id'); for (const [name, value] of Object.entries(key)) query = query.eq(name, value); return query.maybeSingle(); };
  const { data: found, error: readError } = await find();
  if (readError) throw readError;
  if (found) return found.id;
  const { data, error } = await db.from(table).insert({ ...key, ...extra }).select('id').single();
  if (same(error)) return (await find()).data.id;
  if (error) throw error;
  return data.id;
}

/** The person's one chat with the office. Works with or without a phone number. */
export async function officeChatOf(db: any, person: { id: string; full_name: string | null; phone: string | null }): Promise<string> {
  const { data, error } = await db.rpc('get_or_create_inbox_conversation', {
    p_portal_user_id: person.id, p_contact_name: person.full_name || 'User', p_phone_number: chatPhone(person.phone) ?? '',
  });
  if (error || !data?.conversation?.id) throw new Error(error?.message ?? 'The chat could not be opened.');
  return data.conversation.id;
}

/** Opens the right chat with a person. The caller only picks the person; which kind of chat follows from who they both are. */
export async function openChatWith(db: any, caller: InboxCaller, personId: string): Promise<Opened | null> {
  const [person] = await peopleFor(db, caller, personId);
  if (!person || person.id !== personId) return null;
  if (caller.role === 'admin') return { kind: 'office', id: await officeChatOf(db, person) };
  if (caller.role === 'school') {
    return person.role === 'teacher'
      ? { kind: 'school', id: await findOrAdd(db, TABLES.school.threads, { school_id: caller.school_id!, teacher_id: person.id }, { subject: 'Messages', created_by: caller.id }) }
      : { kind: 'office', id: await officeChatOf(db, person) };
  }
  const teacherId = caller.role === 'teacher' ? caller.id : person.id;
  if (caller.role === 'teacher' && person.role === 'school') {
    return { kind: 'school', id: await findOrAdd(db, TABLES.school.threads, { school_id: person.school_id!, teacher_id: caller.id }, { subject: 'Messages', created_by: caller.id }) };
  }
  if (caller.role === 'student' || person.role === 'student') {
    return { kind: 'student', id: await findOrAdd(db, TABLES.student.threads, { student_id: caller.role === 'student' ? caller.id : person.id, teacher_id: teacherId }) };
  }
  const parent = caller.role === 'parent' ? caller : person;
  const children = await childrenOf(db, parent);
  if (!children.length) return null;
  // One chat for a parent and a teacher, however many children they share.
  const { data: open } = await db.from(TABLES.parent.threads).select('id').eq('parent_id', parent.id).eq('teacher_id', teacherId).order('created_at').limit(1).maybeSingle();
  if (open) return { kind: 'parent', id: open.id };
  let child = children[0];
  if (children.length > 1) {
    const { data: rows } = await db.from('portal_users').select('id, school_id').in('id', children);
    const { data: teacher } = await db.from('portal_users').select('id, school_id').eq('id', teacherId).maybeSingle();
    const schools = await callerSchools(db, { id: teacherId, role: 'teacher', school_id: teacher?.school_id ?? null } as InboxCaller);
    child = (rows ?? []).find((row: any) => schools.includes(row.school_id))?.id ?? child;
  }
  return { kind: 'parent', id: await findOrAdd(db, TABLES.parent.threads, { parent_id: parent.id, teacher_id: teacherId, student_id: child }) };
}
