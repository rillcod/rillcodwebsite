export type OnFileParent = { parent_name?: string | null; parent_email?: string | null; parent_phone?: string | null } | null | undefined;
export type LinkedParent = { id: string; full_name: string | null; email: string | null; phone: string | null };
export type ParentContact = { userId: string | null; name: string; email: string | null; phone: string | null };

/**
 * Who a message about a learner goes to. A confirmed parent is the true destination, so
 * once there is one, an older number or email on the learner's record gets nothing: it may
 * belong to someone else. The record is used only while nobody has confirmed.
 */
export function trueParentContacts(linked: LinkedParent[], onFile: OnFileParent): ParentContact[] {
  const clean = (value: string | null | undefined) => value?.trim() || null;
  const confirmed = linked
    .map((p) => ({ userId: p.id, name: clean(p.full_name) ?? 'Parent/Guardian', email: clean(p.email)?.toLowerCase() ?? null, phone: clean(p.phone) }))
    .filter((p) => p.email || p.phone);
  if (confirmed.length > 0) return confirmed;
  const email = clean(onFile?.parent_email)?.toLowerCase() ?? null;
  const phone = clean(onFile?.parent_phone);
  return email || phone ? [{ userId: null, name: clean(onFile?.parent_name) ?? 'Parent/Guardian', email, phone }] : [];
}
