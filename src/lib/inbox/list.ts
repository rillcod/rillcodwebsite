import { fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { childNames, parentLine, type InboxCaller } from './people';
import { seatIn, TABLES } from './threads';
import { aboutLine, roleWord, type InboxChat, type PrivateKind } from './types';

const OFFICE = `id, phone_number, contact_name, portal_user_id, assigned_staff_id, last_message_at, last_message_preview, unread_count, opted_out, user_seen_at,
  person:portal_users!whatsapp_conversations_portal_user_id_fkey(id, full_name, email, role, school_id, school_name, section_class)`;
const NEWEST = 300;

/** May this caller see an office chat? The same rule for the list, the messages and a reply. */
export function mayOpenOffice(caller: Pick<InboxCaller, 'id' | 'role' | 'school_id'>, chat: { portal_user_id: string | null; assigned_staff_id: string | null }, personSchoolId: string | null): boolean {
  if (chat.portal_user_id === caller.id || caller.role === 'admin') return true;
  if (caller.role === 'parent' || caller.role === 'student') return false;
  if (chat.assigned_staff_id === caller.id) return true;
  return caller.role === 'school' && !!caller.school_id && !!chat.portal_user_id && personSchoolId === caller.school_id;
}

async function officeChats(db: any, caller: InboxCaller): Promise<any[]> {
  const newest = (query: any) => query.order('last_message_at', { ascending: false }).limit(NEWEST);
  const queries = [caller.role === 'admin' ? newest(db.from('whatsapp_conversations').select(OFFICE))
    : newest(db.from('whatsapp_conversations').select(OFFICE).or(`portal_user_id.eq.${caller.id},assigned_staff_id.eq.${caller.id}`))];
  if (caller.role === 'school' && caller.school_id) {
    queries.push(newest(db.from('whatsapp_conversations').select(OFFICE.replace('_fkey(', '_fkey!inner(')).eq('person.school_id', caller.school_id)));
  }
  const results = await Promise.all(queries);
  const failed = results.find((result) => result.error);
  if (failed) throw new Error(failed.error.message);
  return [...new Map(results.flatMap((result) => result.data ?? []).map((row: any) => [row.id, row])).values()];
}

/** How many office replies this person has not opened yet. */
async function repliesNotSeen(db: any, chat: any): Promise<number> {
  let query = db.from('whatsapp_messages').select('id', { count: 'exact', head: true }).eq('conversation_id', chat.id).eq('direction', 'outbound');
  if (chat.user_seen_at) query = query.gt('created_at', chat.user_seen_at);
  return (await query).count ?? 0;
}

async function privateChats(db: any, caller: InboxCaller, kind: PrivateKind): Promise<InboxChat[]> {
  const table = TABLES[kind];
  const names = 'id, full_name, email, phone, school_id, school_name, section_class';
  const other = kind === 'school' ? 'school:schools(id, name)'
    : kind === 'parent' ? `parent:portal_users!parent_teacher_threads_parent_id_fkey(${names}), student:portal_users!parent_teacher_threads_student_id_fkey(${names})`
      : `student:portal_users!student_teacher_threads_student_id_fkey(${names})`;
  let query = db.from(table.threads)
    .select(`*, teacher:portal_users!${table.threads}_teacher_id_fkey(${names}), ${other}, last:${table.messages}(body, ${table.at})`)
    .order(table.at, { referencedTable: 'last', ascending: false }).limit(1, { referencedTable: 'last' })
    .order(kind === 'parent' ? 'created_at' : 'updated_at', { ascending: false }).limit(NEWEST);
  if (caller.role === 'parent') query = query.eq('parent_id', caller.id);
  else if (caller.role === 'student') query = query.eq('student_id', caller.id);
  else if (caller.role === 'teacher') query = query.eq('teacher_id', caller.id);
  else if (caller.role === 'school' && kind === 'school') query = query.eq('school_id', caller.school_id);
  else if (caller.role === 'school') query = query.not('student', 'is', null);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const rows = (data ?? []).map((row: any) => ({ row, seat: seatIn(kind, row, caller, row.student?.school_id) })).filter((item: any) => item.seat);
  const mine = rows.filter((item: any) => item.seat === 'member').map((item: any) => item.row.id);
  const { data: waiting, error: waitingError } = await fetchRowsByIds<any>(mine, (batch) =>
    db.from(table.messages).select(table.link).in(table.link, batch).eq('is_read', false).neq('sender_id', caller.id));
  if (waitingError) throw new Error(waitingError.message);
  const unread = new Map<string, number>();
  for (const row of waiting) unread.set(row[table.link], (unread.get(row[table.link]) ?? 0) + 1);

  return rows.map(({ row, seat }: any): InboxChat => {
    const side = kind === 'parent' ? row.parent : kind === 'student' ? row.student : { full_name: row.school?.name };
    const iAmTeacher = row.teacher_id === caller.id;
    const child = row.student?.full_name;
    const watching = seat === 'watching';
    const them = kind === 'parent' ? aboutLine(child ? `Parent of ${child}` : 'Parent', row.student?.school_name)
      : kind === 'student' ? aboutLine('Learner', row.student?.section_class, row.student?.school_name) : 'School';
    return {
      id: row.id, kind, watching,
      name: (watching || iAmTeacher ? side?.full_name : row.teacher?.full_name)?.trim() || 'No name yet',
      about: watching ? aboutLine(them, `with ${row.teacher?.full_name ?? 'a teacher'}`)
        : iAmTeacher ? them : aboutLine(kind === 'parent' && child ? `Teacher of ${child}` : 'Teacher'),
      role: watching || iAmTeacher ? kind : 'teacher',
      last_at: row.last?.[0]?.[table.at] ?? row.created_at, last_words: row.last?.[0]?.body ?? '',
      unread: unread.get(row.id) ?? 0,
      ...(iAmTeacher && kind === 'parent' ? { phone: side?.phone, email: side?.email } : {}),
      person_id: iAmTeacher && kind !== 'school' ? side?.id : null,
      school: row.student?.school_name ?? row.school?.name ?? null,
    };
  });
}

/** Every chat this person is part of, newest first. One list for every role. */
export async function loadInbox(db: any, caller: InboxCaller): Promise<InboxChat[]> {
  const kinds: PrivateKind[] = caller.role === 'parent' ? ['parent'] : caller.role === 'student' ? ['student'] : ['parent', 'student', 'school'];
  const [office, ...between] = await Promise.all([officeChats(db, caller), ...kinds.map((kind) => privateChats(db, caller, kind))]);
  const [children, staff] = await Promise.all([
    childNames(db, office.filter((row) => row.person?.role === 'parent' && row.portal_user_id !== caller.id).map((row) => row.portal_user_id)),
    fetchRowsByIds<any>(office.map((row) => row.assigned_staff_id).filter(Boolean), (batch) => db.from('portal_users').select('id, full_name').in('id', batch)),
  ]);
  const staffNames = new Map(staff.data.map((row) => [row.id, row.full_name]));
  const mine = office.find((row) => row.portal_user_id === caller.id);
  const mineUnread = mine ? await repliesNotSeen(db, mine) : 0;

  const chats = office.map((row): InboxChat => {
    if (row.portal_user_id === caller.id) {
      return { id: row.id, kind: 'office', name: 'Rillcod office', about: 'Ask us anything', role: 'admin', watching: false, last_at: row.last_message_at, last_words: row.last_message_preview ?? '', unread: mineUnread };
    }
    const person = row.person;
    return {
      id: row.id, kind: 'office', watching: false,
      name: person?.full_name?.trim() || row.contact_name?.trim() || (row.phone_number ? `+${row.phone_number}` : 'No name yet'),
      about: person ? aboutLine(person.role === 'parent' ? parentLine(children.get(person.id)) : roleWord(person.role), person.section_class, person.school_name) : 'Not on the app yet',
      role: person?.role ?? 'external',
      last_at: row.last_message_at, last_words: row.last_message_preview ?? '', unread: row.unread_count ?? 0,
      phone: row.phone_number, email: person?.role === 'student' ? null : person?.email ?? null, person_id: row.portal_user_id, school: person?.school_name ?? null,
      answered_by: row.assigned_staff_id, answered_by_name: staffNames.get(row.assigned_staff_id) ?? null, stopped: !!row.opted_out,
    };
  });
  return [...chats, ...between.flat()].sort((a, b) => String(b.last_at ?? '').localeCompare(String(a.last_at ?? '')));
}
