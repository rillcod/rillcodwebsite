import { sameClassName } from '@/lib/reports/term-students';

/**
 * The class a learner was in during a finished term, for a report being written
 * up late. Uses that term's class list; falls back to today's class only when
 * the report is headed with that same class name. Otherwise no class is linked:
 * the class name on the report still says where it belongs.
 */
export async function classDuringTerm(
  admin: any,
  input: { studentId: string; termId: string; sectionClass: string; currentClassId: string | null },
): Promise<{ classId: string | null; error?: string }> {
  if (!input.studentId) return { classId: null };
  let rosterIds: string[] = [];
  if (input.termId) {
    const { data, error } = await admin
      .from('class_term_rosters')
      .select('class_id')
      .eq('student_id', input.studentId)
      .eq('term_id', input.termId)
      .order('updated_at', { ascending: false });
    if (error) return { classId: null, error: error.message };
    rosterIds = ((data ?? []) as Array<{ class_id: string | null }>).map((r) => r.class_id).filter(Boolean) as string[];
  }
  const ids = [...new Set([...rosterIds, input.currentClassId].filter(Boolean) as string[])];
  if (ids.length === 0) return { classId: null };
  const { data: classes, error } = await admin.from('classes').select('id, name').in('id', ids);
  if (error) return { classId: null, error: error.message };
  const named = ids.find((id) => sameClassName((classes ?? []).find((c: any) => c.id === id)?.name, input.sectionClass));
  if (named) return { classId: named };
  return { classId: input.sectionClass.trim() ? null : rosterIds[0] ?? null };
}
