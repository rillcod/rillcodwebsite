import { trueParentContacts, type ParentContact } from '@/lib/parents/true-contact';
import { isDeliverableExternalEmail, normalizeWhatsAppPhone } from '@/lib/finance/smart-communication';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import type { Reach } from './who-paid';

export const REMINDED = 'who_paid_reminder';

/** The family of each learner, by the same rule every other message uses: a confirmed parent first. */
export async function loadContacts(db: any, learnerIds: string[]): Promise<Map<string, ParentContact[]>> {
  const kids = await fetchRowsByIds<any>(learnerIds, (ids) => db.from('students').select('id, user_id, parent_name, parent_email, parent_phone').in('user_id', ids));
  if (kids.error) throw new Error(kids.error.message);
  const links = await fetchRowsByIds<any>(kids.data.map((k) => k.id), (ids) => db.from('parent_student_links').select('student_id, parent_id').in('student_id', ids));
  if (links.error) throw new Error(links.error.message);
  const parents = await fetchRowsByIds<any>([...new Set(links.data.map((l) => l.parent_id as string))], (ids) => db.from('portal_users').select('id, full_name, email, phone').in('id', ids));
  if (parents.error) throw new Error(parents.error.message);
  const byId = new Map(parents.data.map((p) => [p.id, p]));
  return new Map(kids.data.map((k) => [k.user_id as string, trueParentContacts(links.data.filter((l) => l.student_id === k.id).map((l) => byId.get(l.parent_id)).filter(Boolean), k)
    .map((c) => ({ ...c, email: isDeliverableExternalEmail(c.email) ? c.email : null, phone: normalizeWhatsAppPhone(c.phone).length >= 11 ? normalizeWhatsAppPhone(c.phone) : null })).filter((c) => c.email || c.phone)]));
}

export async function loadReach(db: any, learnerIds: string[]): Promise<Map<string, Reach>> {
  const [contacts, log] = await Promise.all([
    loadContacts(db, learnerIds),
    fetchRowsByIds<any>(learnerIds, (ids) => allRows<any>(db.from('finance_automation_log').select('id, entity_id, channel, created_at').eq('action', REMINDED).eq('status', 'success').in('entity_id', ids)) as any),
  ]);
  if (log.error) throw new Error(log.error.message);
  const last = new Map<string, string>();
  for (const r of log.data) { const day = String(r.created_at).slice(0, 10), key = `${r.channel}:${r.entity_id}`; if (day > (last.get(key) ?? '')) last.set(key, day); }
  return new Map(learnerIds.map((id) => { const all = contacts.get(id) ?? []; const own = all.find((c) => c.phone); return [id, { email: all.some((c) => c.email), phone: !!own, tel: own?.phone ?? null, parent: own && own.name !== 'Parent/Guardian' ? own.name : null, last: { email: last.get(`email:${id}`) ?? null, whatsapp: last.get(`whatsapp:${id}`) ?? null } }]; }));
}
