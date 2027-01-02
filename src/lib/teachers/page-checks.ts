import { trueOfAll } from './checks';

/** The teachers of one online class: those named for private lessons, else whoever owns its running classes. */
async function teachersOf(db: any, page: { id: string; content?: any }): Promise<string[]> {
  const named = (page.content?.private?.teachers ?? []).map((t: any) => t.id).filter(Boolean);
  if (named.length) return [...new Set<string>(named)];
  const { data: row } = await db.from('special_program_pages').select('academic_offering_id').eq('id', page.id).maybeSingle();
  if (!row?.academic_offering_id) return [];
  const { data: rooms, error } = await db.from('classes').select('teacher_id').eq('academic_offering_id', row.academic_offering_id).eq('status', 'active');
  // A class with no teacher yet says nothing about the one who will come.
  if (error || !rooms?.length || rooms.some((r: any) => !r.teacher_id)) return [];
  return [...new Set<string>(rooms.map((r: any) => r.teacher_id))];
}

/** Lines a family may read about the people who teach this class. Empty when nothing is on record. */
export async function checksForPage(db: any, page: { id: string; content?: any }): Promise<string[]> {
  const ids = await teachersOf(db, page);
  if (!ids.length) return [];
  const { data, error } = await db.from('teacher_checks').select('teacher_id, kind').in('teacher_id', ids);
  if (error) throw new Error(error.message);
  return trueOfAll(ids, data ?? []);
}
