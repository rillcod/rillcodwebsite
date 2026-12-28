import { SMTP_FROM_EMAIL, SMTP_FROM_NAME } from '@/config/brand';
import { assertDispatched } from '@/lib/communication/flood-guard';
import { buildRillcodTransactionalEmailHtml, escapeHtml } from '@/lib/email/rillcod-transactional-email';
import type { ParentContact } from '@/lib/parents/true-contact';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { deliverNotificationsOnce } from '@/lib/notifications/deliver-once';
import { notificationsService } from '@/services/notifications.service';
import { loadWhoPaid } from './load-who-paid';
import { loadContacts, REMINDED } from './reach';
import { deliverReminder } from './reminders/orchestrator';
import { familyLink } from './pay-link';
import { mayRemind, MOST_REMINDERS, owes, sayTo, type AutoRemind, type Payer, type WhoPaidData } from './who-paid';

/** Families we can only reach on WhatsApp. Their teacher gets one notice a week, with the messages ready to send. */
async function tellTeachers(db: any, page: WhoPaidData, people: Payer[], today: string): Promise<number> {
  if (!people.length) return 0;
  const { data, error } = await allRows<any>(db.from('classes').select('id, teacher_id, portal_users!classes_teacher_id_fkey(is_active)').eq('school_id', page.schoolId).not('teacher_id', 'is', null));
  if (error) throw new Error(error.message);
  const teacher = new Map<string, string>((data ?? []).filter((c: any) => c.portal_users?.is_active !== false).map((c: any) => [c.id, c.teacher_id]));
  const count = new Map<string, number>();
  for (const p of people) { const id = teacher.get(p.classId ?? ''); if (id) count.set(id, (count.get(id) ?? 0) + 1); }
  const week = Math.floor(Date.parse(today) / (7 * 86_400_000));
  await deliverNotificationsOnce(db, [...count].map(([id, n]) => ({
    user_id: id, title: n === 1 ? 'One family to remind on WhatsApp' : `${n} families to remind on WhatsApp`, type: 'info', is_read: false,
    message: `${page.schoolName}, ${page.term.label}: no payment is written yet for ${n === 1 ? 'one learner' : `${n} learners`} of yours. The messages are ready. Open the page and send them.`,
    action_url: `/dashboard/finance?workspace=paid&school=${page.schoolId}&term=${page.term.key}&remind=whatsapp`,
  })), { sourceType: REMINDED, sourceId: page.schoolId, version: `${page.term.key}:${week}` }, { replaceUnread: true });
  return count.size;
}

export const familyName = (c: ParentContact) => (c.name === 'Parent/Guardian' ? 'Parent' : c.name);
export const aboutReminder = (page: WhoPaidData, today: string, by: string) => ({ stream: 'school_billing' as const, action: REMINDED, entityType: 'learner', stage: `who-paid:${page.term.key}:${today}`, metadata: { school_id: page.schoolId, term: page.term.key, by } });

/** Sends the soft reminder by email. `automated` ones pass the daily message limit; a person's own do not. */
export async function emailFamilies(db: any, page: WhoPaidData, people: Payer[], words: string, options: { today: string; by: string; automated: boolean; /** Add the family's own page. */ link: boolean; deadline?: number }): Promise<{ sent: number; failed: string[] }> {
  const contacts = await loadContacts(db, people.map((p) => p.id));
  let sent = 0;
  const failed: string[] = [];
  for (const one of people) {
    if (options.deadline && Date.now() > options.deadline) break;
    const to = contacts.get(one.id)?.find((c) => c.email);
    if (!to?.email) continue;
    const done = await deliverReminder({ ...aboutReminder(page, options.today, options.by), entityId: one.id, channel: 'email', deliver: async () => {
      assertDispatched(await notificationsService.sendExternalEmail({
        to: to.email!, subject: `${one.name}: ${page.term.label} class fee`, fromName: SMTP_FROM_NAME, fromEmail: SMTP_FROM_EMAIL, automated: options.automated, templateKey: REMINDED, eventType: REMINDED,
        html: buildRillcodTransactionalEmailHtml({ title: `About ${one.name}'s class fee`, eyebrow: page.schoolName, summaryRows: [{ label: 'Child', value: one.name }, ...(one.grade ? [{ label: 'Class', value: one.grade }] : []), { label: 'School', value: page.schoolName }, { label: 'Term', value: page.term.label }, ...(one.fee > 0 ? [{ label: 'Class fee', value: `₦${one.fee.toLocaleString('en-NG')}`, highlight: true }] : [])], bodyHtml: `<p style="margin:0 0 14px;">Hello ${escapeHtml(familyName(to))},</p>${sayTo(words, one).split(/\n+/).map((p) => `<p style="margin:0 0 14px;">${escapeHtml(p)}</p>`).join('')}`, ...(options.link && { cta: { href: familyLink(one.id, page.term.key), label: page.terms.online ? 'Pay or send your receipt' : 'Send your receipt' } }) }),
      }) as any);
    } });
    if (done.status === 'failed') failed.push(one.name); else if (done.status === 'success') sent++;
  }
  return { sent, failed };
}

/**
 * The daily job: schools whose teacher switched weekly reminders on. A family that has paid is left out by
 * itself, and nobody is written to more than MOST_REMINDERS times in a term.
 */
export async function runWeeklyReminders(db: any, deadline: number, today = new Date().toISOString().slice(0, 10)): Promise<{ schools: number; sent: number; failed: number }> {
  const { data, error } = await allRows<any>(db.from('finance_workspace_records').select('id, school_id, payload').eq('kind', 'sbs_pricing').is('deleted_at', null).not('payload->remind', 'is', null));
  if (error) throw new Error(error.message);
  const report = { schools: 0, sent: 0, failed: 0 };
  for (const record of data ?? []) {
    if (Date.now() > deadline) break;
    const remind = record.payload?.remind as AutoRemind | null;
    if (!remind?.term || !remind.words) continue;
    try {
      const page = await loadWhoPaid(db, record.school_id, { wanted: remind.term, role: 'admin' });
      if (!page || page.term.key !== remind.term) continue;
      const due = page.classes.flatMap((c) => c.people).filter((p) => owes(p) && mayRemind(p.reach, p.reach?.email ? 'email' : 'whatsapp', today));
      if (!due.length) continue;
      const log = await fetchRowsByIds<any>(due.map((p) => p.id), (ids) => allRows<any>(db.from('finance_automation_log').select('id, entity_id').eq('action', REMINDED).eq('status', 'success').like('stage', `who-paid:${remind.term}:%`).in('entity_id', ids)) as any);
      if (log.error) throw new Error(log.error.message);
      const people = due.filter((p) => log.data.filter((r) => r.entity_id === p.id).length < MOST_REMINDERS);
      await tellTeachers(db, page, people.filter((p) => !p.reach?.email), today);
      const done = await emailFamilies(db, page, people.filter((p) => p.reach?.email), remind.words, { today, by: remind.by?.name ?? 'weekly', automated: true, link: remind.link !== false, deadline });
      report.schools++; report.sent += done.sent; report.failed += done.failed.length;
    } catch (cause) {
      // One school with a problem must not stop the others.
      console.error('[weekly reminders]', record.school_id, cause); report.failed++;
    }
  }
  return report;
}
