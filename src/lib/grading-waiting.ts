import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { allRows } from '@/lib/supabase/fetch-all-rows';

/** Marking is owed whatever term it belongs to, so nothing here looks at the calendar. */
/** Work a learner corrected and sent back waits for its teacher just like new work. */
export const TO_MARK = ['submitted', 'late', 'resubmitted', 'pending_review', 'under_review'];

export type SetWork = { created_by?: string | null; class_id?: string | null; school_id?: string | null; metadata?: any };
export type Marker = { id: string; classIds: Set<string>; schoolIds: Set<string> };

/** Work a teacher marks: what they set, their own classes, or school-wide work with no class. */
export function isTheirsToMark(work: SetWork | null | undefined, marker: Marker): boolean {
  if (!work) return false;
  if (work.created_by === marker.id) return true;
  const target = work.metadata?.target_class_id || work.class_id;
  if (target) return marker.classIds.has(target);
  return !!work.school_id && marker.schoolIds.has(work.school_id);
}

export async function loadMarker(db: any, user: { id: string; school_id: string | null }): Promise<Marker> {
  const [classes, schoolIds] = await Promise.all([
    allRows<any>(db.from('classes').select('id').eq('teacher_id', user.id)),
    getTeacherSchoolIds(user.id, user.school_id, db),
  ]);
  if (classes.error) throw new Error(classes.error.message);
  return { id: user.id, classIds: new Set<string>((classes.data ?? []).map((row: any) => row.id)), schoolIds: new Set(schoolIds) };
}

/** How much waits for one teacher. The dashboard number and the Mark work list must agree. */
export async function countWaiting(db: any, user: { id: string; school_id: string | null }): Promise<{ assignments: number; exams: number }> {
  const [marker, work, papers] = await Promise.all([
    loadMarker(db, user),
    allRows<any>(db.from('assignment_submissions').select('id, assignments!assignment_id(created_by, class_id, school_id, metadata)').in('status', TO_MARK)),
    allRows<any>(db.from('cbt_sessions').select('id, cbt_exams(created_by, class_id, school_id)').eq('needs_grading', true)),
  ]);
  if (work.error || papers.error) throw new Error((work.error ?? papers.error).message);
  return {
    assignments: (work.data ?? []).filter((row: any) => isTheirsToMark(row.assignments, marker)).length,
    exams: (papers.data ?? []).filter((row: any) => isTheirsToMark(row.cbt_exams, marker)).length,
  };
}
