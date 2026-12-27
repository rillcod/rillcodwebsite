/** The children of a contact who has no account yet, shown as they are in class today. */
export type ContactChild = { id: string; full_name: string; school_name: string | null; grade_level: string | null; section_class: string | null; relationship: string; user_id?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

export async function childrenOfContact(db: any, meta: Record<string, any>): Promise<ContactChild[]> {
  const kids: Record<string, any>[] = Array.isArray(meta.children) ? meta.children : [];
  const forms = (Array.isArray(meta.form_leads) ? meta.form_leads : []).filter((id: unknown) => UUID.test(String(id)));
  const { data: joined } = forms.length
    ? await db.from('form_lead_child_links').select('student_portal_user_id, metadata').in('lead_id', forms).in('status', ['approved', 'onboarded'])
    : { data: [] };
  const byName = new Map<string, string>(((joined ?? []) as any[]).map((l) => [String(l.metadata?.student_name ?? '').trim().toLowerCase(), l.student_portal_user_id]));
  const learnerOf = (c: Record<string, any>): string | undefined => c.learner_id || byName.get(String(c.name ?? '').trim().toLowerCase());
  const ids = [...new Set(kids.map(learnerOf).filter(Boolean))];
  const { data: learners } = ids.length
    ? await db.from('portal_users').select('id, full_name, school_name, grade, section_class').in('id', ids).not('is_deleted', 'is', true)
    : { data: [] };
  const now = new Map<string, any>(((learners ?? []) as any[]).map((l) => [l.id, l]));
  return kids.map((c, i) => {
    const learner = now.get(learnerOf(c) ?? '');
    return {
      id: learner?.id ?? `book-child-${i}`, user_id: learner?.id,
      full_name: learner?.full_name ?? c.name, school_name: learner?.school_name ?? c.school ?? null,
      grade_level: learner?.grade ?? c.grade ?? c.class ?? null, section_class: learner?.section_class ?? c.class ?? null,
      relationship: c.relationship || 'child',
    };
  });
}
