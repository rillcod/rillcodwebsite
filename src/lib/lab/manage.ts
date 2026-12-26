import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';

/** A teacher may manage work saved by a learner in their own class, or by their own learner. */
export async function teacherCanManageProject(teacherId: string, projectId: string) {
  const admin = createAdminClient();
  const { data: project } = await admin.from('lab_projects').select('user_id').eq('id', projectId).maybeSingle();
  if (!project?.user_id) return false;

  const { data: classes } = await admin
    .from('classes')
    .select('id')
    .eq('teacher_id', teacherId);
  const classIds = (classes ?? []).map((row: any) => row.id).filter(Boolean);

  let studentQuery = admin
    .from('portal_users')
    .select('id')
    .eq('id', project.user_id)
    .eq('role', 'student');
  const scopeParts = [`primary_teacher_id.eq.${teacherId}`];
  if (classIds.length > 0) scopeParts.push(`class_id.in.(${classIds.join(',')})`);
  studentQuery = studentQuery.or(scopeParts.join(',')) as typeof studentQuery;

  const { data: student } = await studentQuery.maybeSingle();
  return !!student;
}
