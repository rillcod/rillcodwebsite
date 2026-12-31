/** Who may change the answers of an exam and have its papers marked again. */
export async function mayCorrectExam(
  admin: any,
  caller: { role: string; id: string; school_id: string | null },
  exam: { created_by?: string | null; class_id?: string | null; school_id?: string | null },
): Promise<boolean> {
  if (caller.role === 'admin') return true;
  if (caller.role !== 'teacher') return false;
  if (exam.created_by && exam.created_by === caller.id) return true;
  if (exam.class_id) {
    const { data: cls } = await admin
      .from('classes')
      .select('teacher_id')
      .eq('id', exam.class_id)
      .maybeSingle();
    if (cls?.teacher_id === caller.id) return true;
  }
  if (exam.school_id && caller.school_id && exam.school_id === caller.school_id) {
    return true;
  }
  return false;
}
