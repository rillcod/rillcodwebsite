import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { getParentLinkScope } from '@/lib/parents/links';
import { learnerClassIds } from '@/lib/programmes/places';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { aboutLine, roleWord, type InboxPerson } from './types';

export type InboxCaller = {
  id: string; role: string; school_id: string | null; full_name: string | null;
  email: string | null; phone: string | null; primary_teacher_id: string | null; class_id: string | null;
};
const ROLES = ['admin', 'teacher', 'school', 'parent', 'student'];
type Person = { id: string; full_name: string | null; role: string; school_id: string | null; school_name: string | null; section_class: string | null; phone: string | null; email: string | null };
const PERSON = 'id, full_name, role, school_id, school_name, section_class, phone, email';

export async function inboxCaller(): Promise<{ db: any; caller: InboxCaller } | null> {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return null;
  const db = createAdminClient() as any;
  const { data } = await db.from('portal_users')
    .select('id, role, school_id, full_name, email, phone, primary_teacher_id, class_id').eq('id', user.id).maybeSingle();
  return data && ROLES.includes(data.role) ? { db, caller: data } : null;
}

/** The schools a member of staff works in. */
export async function callerSchools(db: any, caller: InboxCaller): Promise<string[]> {
  if (caller.role === 'teacher') return getTeacherSchoolIds(caller.id, caller.school_id, db);
  return caller.school_id ? [caller.school_id] : [];
}

/** The login ids of the learners a parent looks after. */
export async function childrenOf(db: any, parent: { id: string; email?: string | null }): Promise<string[]> {
  return (await getParentLinkScope(db, parent)).studentUserIds;
}

/** The teachers of these learners: whoever has one of their classes. */
export async function teachersOf(db: any, learnerIds: string[]): Promise<string[]> {
  if (!learnerIds.length) return [];
  const { data: learners, error } = await db.from('portal_users').select('id, class_id, primary_teacher_id').in('id', learnerIds);
  if (error) throw error;
  const classIds = [...new Set((await Promise.all((learners ?? []).map((learner: any) => learnerClassIds(db, learner)))).flat())];
  const { data: classes, error: classError } = classIds.length
    ? await db.from('classes').select('teacher_id').in('id', classIds) : { data: [], error: null };
  if (classError) throw classError;
  return [...new Set([...(classes ?? []).map((row: any) => row.teacher_id), ...(learners ?? []).map((row: any) => row.primary_teacher_id)].filter(Boolean))] as string[];
}

/** Every person this caller may write to. Learners and parents see only their own teachers. */
export async function peopleFor(db: any, caller: InboxCaller, only?: string): Promise<Person[]> {
  const base = () => {
    const query = db.from('portal_users').select(PERSON).eq('is_active', true).neq('is_deleted', true).neq('id', caller.id).order('full_name');
    return only ? query.eq('id', only) : query;
  };
  const read = async (query: any): Promise<Person[]> => {
    const { data, error } = await allRows<{ data: any; error: any }>(query);
    if (error) throw new Error(error.message);
    return data ?? [];
  };
  if (caller.role === 'admin') return read(base().in('role', ROLES));
  if (caller.role === 'student' || caller.role === 'parent') {
    const ids = await teachersOf(db, caller.role === 'student' ? [caller.id] : await childrenOf(db, caller));
    return ids.length ? read(base().in('id', ids).eq('role', 'teacher')) : [];
  }
  const schools = await callerSchools(db, caller);
  if (!schools.length) return [];
  const inSchool = await read(base().in('school_id', schools).in('role', caller.role === 'teacher' ? ['student', 'parent', 'school'] : ['student', 'parent', 'teacher']));
  // A parent's own record often names no school, and a teacher may serve several: follow the join, not the label.
  const more: string[] = [];
  if (caller.role === 'school') {
    const { data, error } = await db.from('teacher_schools').select('teacher_id').in('school_id', schools);
    if (error) throw error;
    more.push(...(data ?? []).map((row: any) => row.teacher_id));
  }
  const { data: joins, error: joinError } = await allRows<{ data: any; error: any }>(db.from('parent_student_links')
    .select('id, parent_id, students!parent_student_links_student_id_fkey!inner(school_id)').in('students.school_id', schools));
  if (joinError) throw new Error(joinError.message);
  more.push(...(joins ?? []).map((row: any) => row.parent_id));
  const known = new Set(inSchool.map((person) => person.id));
  const missing = [...new Set(more)].filter((id) => id && !known.has(id) && id !== caller.id && (!only || id === only));
  const { data: extra, error } = await fetchRowsByIds<Person>(missing, (batch) =>
    db.from('portal_users').select(PERSON).in('id', batch).in('role', ['parent', 'teacher']).eq('is_active', true).neq('is_deleted', true));
  if (error) throw new Error(error.message);
  return [...inSchool, ...extra].sort((a, b) => (a.full_name ?? '').localeCompare(b.full_name ?? ''));
}

/** "Parent of Ada and Bayo" for each parent named. */
export async function childNames(db: any, parentIds: string[]): Promise<Map<string, string[]>> {
  const { data } = await fetchRowsByIds<any>(parentIds, (batch) => db.from('parent_student_links')
    .select('parent_id, students!parent_student_links_student_id_fkey(full_name, school_name)').in('parent_id', batch));
  const out = new Map<string, string[]>();
  for (const row of data) {
    const first = String(row.students?.full_name ?? '').trim();
    if (first) out.set(row.parent_id, [...(out.get(row.parent_id) ?? []), first]);
  }
  return out;
}

export function parentLine(children: string[] | undefined) {
  if (!children?.length) return 'Parent';
  return `Parent of ${children.length > 2 ? `${children[0]} and ${children.length - 1} more` : children.join(' and ')}`;
}

/** What the "New message" list shows. Parents and learners never receive anyone's phone number or email. */
export function asPerson(person: Person, caller: InboxCaller, children?: string[]): InboxPerson {
  const open = caller.role === 'admin' || caller.role === 'teacher' || caller.role === 'school';
  return {
    id: person.id, name: person.full_name?.trim() || 'No name yet', role: person.role,
    about: aboutLine(person.role === 'parent' ? parentLine(children) : roleWord(person.role), person.section_class, person.school_name),
    ...(open ? { phone: person.phone, email: person.role === 'student' ? null : person.email } : {}),
  };
}
