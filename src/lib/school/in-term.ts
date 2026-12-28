import { shouldReplaceRosterRow } from '@/lib/academic/session-scope';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';

export type InTerm = { name: string; classId: string | null; className: string; grade: string | null };

/** Who was in a school in one past term, and in which class, from that term's own register. */
export async function learnersInTerm(db: any, schoolId: string, termId: string): Promise<Map<string, InTerm>> {
  const { data: register, error } = await allRows<any>(db.from('class_term_rosters').select('id, student_id, class_id, class_name, status, started_at, reinstated_at, ended_at').eq('school_id', schoolId).eq('term_id', termId));
  if (error) throw new Error(`register: ${error.message}`);
  const row = new Map<string, any>();
  for (const r of register ?? []) if (shouldReplaceRosterRow(row.get(r.student_id), r)) row.set(r.student_id, r);
  const classIds = [...new Set([...row.values()].filter((r) => !r.class_name && r.class_id).map((r) => r.class_id as string))];
  const [people, classes] = await Promise.all([
    fetchRowsByIds<any>([...row.keys()], (ids) => db.from('portal_users').select('id, full_name, grade').in('id', ids)),
    fetchRowsByIds<any>(classIds, (ids) => db.from('classes').select('id, name').in('id', ids)),
  ]);
  const failed = people.error ?? classes.error;
  if (failed) throw new Error(failed.message);
  const className = new Map(classes.data.map((c) => [c.id, c.name]));
  return new Map(people.data.filter((p) => p.full_name && row.get(p.id).status !== 'withdrawn').map((p) => {
    const r = row.get(p.id);
    return [p.id as string, { name: p.full_name, classId: r.class_id ?? null, className: r.class_name || className.get(r.class_id) || '', grade: p.grade ?? null }];
  }));
}
