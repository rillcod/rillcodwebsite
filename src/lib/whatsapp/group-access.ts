import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getTeacherSchoolIds } from '@/lib/auth-utils';

type Caller = { id: string; role: string; school_id: string | null };
type Group = { id: string; school_id: string | null; class_id: string | null; created_by: string | null };

/**
 * The groups this person may see and write to. The office: all. A school: its own. A teacher: groups they
 * added, groups of classes they teach now, and groups for a whole school they work in.
 */
export async function groupsICanUse<T extends Group>(db: SupabaseClient<any>, caller: Caller, groups: T[]): Promise<T[]> {
  if (caller.role === 'admin') return groups;
  if (caller.role === 'school') return groups.filter((group) => !!group.school_id && group.school_id === caller.school_id);
  if (caller.role !== 'teacher') return [];
  const schools = await getTeacherSchoolIds(caller.id, caller.school_id, db);
  const classIds = [...new Set(groups.map((group) => group.class_id).filter(Boolean))] as string[];
  const mine = new Set<string>();
  for (let from = 0; from < classIds.length; from += 200) {
    const { data, error } = await db.from('classes').select('id').in('id', classIds.slice(from, from + 200)).eq('teacher_id', caller.id);
    if (error) throw error;
    for (const row of data ?? []) mine.add(row.id);
  }
  return groups.filter((group) => group.class_id
    ? mine.has(group.class_id)
    : group.created_by === caller.id || (!!group.school_id && schools.includes(group.school_id)));
}

/** Adding, changing and removing a link: the office, the class teacher, or whoever added it. A school only reads and writes messages. */
export async function canChangeGroup(db: SupabaseClient<any>, caller: Caller, group: Group): Promise<boolean> {
  if (caller.role === 'admin') return true;
  if (caller.role !== 'teacher') return false;
  if (group.created_by === caller.id) return true;
  return !!group.class_id && (await groupsICanUse(db, caller, [group])).length === 1;
}
