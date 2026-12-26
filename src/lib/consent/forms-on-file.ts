import 'server-only';
import { isActiveLeadChildLink } from './lead-child-links';

/** Which of these learners have a consent form in the app: filled in online, signed by a parent, or for a brother or sister too. */
export async function formsOnFile(db: { from: (table: string) => any }, learners: string[]): Promise<string[]> {
  if (!learners.length) return [];
  const results = await Promise.all([
    db.from('form_leads').select('matched_student_id').in('matched_student_id', learners),
    db.from('form_lead_child_links').select('student_portal_user_id, status').in('student_portal_user_id', learners),
    db.from('consent_responses').select('students!inner(user_id)').in('students.user_id', learners),
  ]);
  for (const { error } of results) if (error) throw error;
  const [forms, children, signed] = results.map((one) => (one.data ?? []) as any[]);
  const found = new Set([...forms.map((row) => row.matched_student_id), ...children.filter((row) => isActiveLeadChildLink(row.status)).map((row) => row.student_portal_user_id), ...signed.map((row) => row.students?.user_id)]);
  return learners.filter((id) => found.has(id));
}
