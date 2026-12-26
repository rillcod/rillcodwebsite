/**
 * A saved result carries the programme link its class had on that day. When the
 * class later moves to another programme, the old link blocks every save with
 * "Academic offering does not match the selected class". The class decides, so
 * its present link goes with each save that names the class.
 */
export async function offeringOfClass(db: any, classId: string | null | undefined): Promise<{ academic_offering_id?: string; offering_period_id?: string | null }> {
  if (!classId) return {};
  const { data, error } = await db.from('classes').select('academic_offering_id, offering_period_id').eq('id', classId).maybeSingle();
  if (error || !data?.academic_offering_id) return {};
  return { academic_offering_id: data.academic_offering_id, offering_period_id: data.offering_period_id ?? null };
}

export const FOLLOWS = ['lesson_plans', 'assignments', 'cbt_exams', 'flashcard_decks', 'student_progress_reports'] as const;

/**
 * After a class moves to another programme, its work of the present term moves
 * with it. Earlier terms and published results stay as they were recorded.
 * Returns the tables that could not be updated.
 */
export async function carryClassOffering(db: any, classId: string): Promise<string[]> {
  const { data: klass } = await db.from('classes').select('term_id, academic_offering_id, offering_period_id').eq('id', classId).maybeSingle();
  if (!klass?.academic_offering_id || !klass.term_id) return [];
  const missed: string[] = [];
  for (const table of FOLLOWS) {
    let query = db.from(table)
      .update({ academic_offering_id: klass.academic_offering_id, offering_period_id: klass.offering_period_id })
      .eq('class_id', classId).eq('term_id', klass.term_id).neq('academic_offering_id', klass.academic_offering_id);
    if (table === 'student_progress_reports') query = query.eq('is_published', false);
    const { error } = await query;
    if (error) { missed.push(table); console.error('[class-offering]', table, error.message); }
  }
  return missed;
}
