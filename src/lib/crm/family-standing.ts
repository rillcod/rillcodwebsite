import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizeCrmEmail, normalizeCrmPhone } from '@/lib/crm/contact-book';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import type { FamilyChild } from '@/lib/crm/family-message';

/**
 * A parent stays a client after a child leaves. This works out, from the class registers, which families
 * have a child with us now and which are past families. Nothing is stored, so a child who comes back
 * moves the family back by itself.
 */
type Row = { status: string | null; class_id?: string | null; at: string | null };

/** A finished class is not leaving: there is a gap between terms. After this long with no class, it is. */
export const GAP_DAYS = 120;

/** true = left, false = with us, null = never started, so not known. */
export function hasLeft(account: { is_active?: boolean | null; is_deleted?: boolean | null } | null, register: Row[], now = new Date()): boolean | null {
  if (!register.length) return null;
  if (account && (account.is_deleted === true || account.is_active === false)) return true;
  if (register.some((row) => row.status === 'active' || row.status === 'paused')) return false;
  const last = [...register].sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))[0];
  if (last.status === 'withdrawn') return true;
  return !!last.at && now.getTime() - new Date(last.at).getTime() > GAP_DAYS * 86_400_000;
}

/** One child still with us keeps the whole family current. */
export function isPastFamily(children: FamilyChild[]): boolean {
  return children.some((child) => child.left === true) && children.every((child) => child.left === true);
}

type Contact = { id: string; user_id?: string | null; email?: string | null; phone?: string | null; metadata?: any };

/** The children of every contact, from joined accounts, the parent details on the learner, and Contacts itself. */
export async function loadFamilies(db: SupabaseClient<any>): Promise<(contact: Contact) => FamilyChild[]> {
  const columns = 'id, user_id, full_name, school_name, grade_level, parent_email, parent_phone';
  const [links, byContact]: Array<{ data: any[] | null; error: any }> = await Promise.all([
    allRows<any>(db.from('parent_student_links').select('id, parent_id, student_id').order('id')),
    // A removed learner still belongs to the family's history.
    allRows<any>(db.from('students').select(columns).or('parent_email.neq."",parent_phone.neq.""').order('id')),
  ]);
  if (links.error || byContact.error) throw links.error ?? byContact.error;
  const students = new Map<string, any>((byContact.data ?? []).map((row) => [row.id, row]));
  const more = [...new Set((links.data ?? []).map((row) => row.student_id).filter((id) => id && !students.has(id)))] as string[];
  const linked = await fetchRowsByIds<any>(more, (ids) => db.from('students').select(columns).in('id', ids));
  if (linked.error) throw linked.error;
  for (const row of linked.data ?? []) students.set(row.id, row);

  const accountIds = [...new Set([...students.values()].map((row) => row.user_id).filter(Boolean))] as string[];
  const [accounts, register] = await Promise.all([
    fetchRowsByIds<any>(accountIds, (ids) => db.from('portal_users').select('id, full_name, is_active, is_deleted, grade, section_class').in('id', ids)),
    fetchRowsByIds<any>(accountIds, (ids) => allRows(db.from('class_term_rosters').select('id, student_id, status, updated_at, ended_at').in('student_id', ids).order('id'))),
  ]);
  if (accounts.error || register.error) throw accounts.error ?? register.error;
  const account = new Map<string, any>((accounts.data ?? []).map((row) => [row.id, row]));
  const rows = new Map<string, Row[]>();
  for (const row of register.data ?? []) rows.set(row.student_id, [...(rows.get(row.student_id) ?? []), { status: row.status, at: row.ended_at ?? row.updated_at }]);

  const children = new Map<string, FamilyChild>();
  const index = { parent: new Map<string, Set<string>>(), email: new Map<string, Set<string>>(), phone: new Map<string, Set<string>>(), learner: new Map<string, Set<string>>() };
  const put = (map: Map<string, Set<string>>, key: string | null | undefined, id: string) => { if (key) map.set(key, (map.get(key) ?? new Set()).add(id)); };
  for (const [id, row] of students) {
    const own = account.get(row.user_id) ?? null;
    children.set(id, { name: own?.full_name || row.full_name || '', school: row.school_name ?? null, className: own?.grade || row.grade_level || null, left: row.user_id ? hasLeft(own, rows.get(row.user_id) ?? []) : null });
    put(index.email, normalizeCrmEmail(row.parent_email), id);
    put(index.phone, normalizeCrmPhone(row.parent_phone), id);
    put(index.learner, row.user_id, id);
  }
  for (const link of links.data ?? []) if (children.has(link.student_id)) put(index.parent, link.parent_id, link.student_id);

  return (contact) => {
    const own: any[] = Array.isArray(contact.metadata?.children) ? contact.metadata.children : [];
    const ids = new Set<string>([
      ...(index.parent.get(contact.user_id || contact.id) ?? []),
      ...(index.email.get(normalizeCrmEmail(contact.email) ?? '-') ?? []),
      ...(index.phone.get(normalizeCrmPhone(contact.phone) ?? '-') ?? []),
      ...own.flatMap((child) => [...(index.learner.get(child?.learner_id) ?? [])]),
    ]);
    return [...ids].map((id) => children.get(id)!).filter((child) => child.name);
  };
}
