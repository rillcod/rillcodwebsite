import { brandContact } from '@/config/brand';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import type { SupabaseClient } from '@supabase/supabase-js';
import { renderMarkdown } from '@/lib/newsletter-markdown';
import { isInAppEmail } from '@/lib/email/rillcod-transactional-email';

type AnySupabase = SupabaseClient<any>;
export type NewsletterTarget = 'all' | 'parents' | 'students' | 'teachers' | 'schools';
export const NEWSLETTER_TARGETS: NewsletterTarget[] = ['all', 'parents', 'students', 'teachers', 'schools'];

const NO_MATCH = '00000000-0000-0000-0000-000000000000';

/** Schools a manager may broadcast to: admin = everywhere (null), school = own, teacher = assigned. */
export async function authorSchoolScope(
  admin: AnySupabase,
  author: { id: string; role: string; school_id: string | null },
): Promise<string[] | null> {
  if (author.role === 'admin') return null; // no restriction
  const ids = new Set<string>();
  if (author.school_id) ids.add(author.school_id);
  if (author.role === 'teacher') {
    const { data } = await admin.from('teacher_schools').select('school_id').eq('teacher_id', author.id);
    (data ?? []).forEach((r: any) => r.school_id && ids.add(r.school_id));
  }
  return [...ids];
}

/** Resolve recipient portal_user ids for a target audience, within the author's school scope. */
export async function resolveRecipients(
  admin: AnySupabase,
  opts: { target: NewsletterTarget; schoolScope: string[] | null; purpose?: 'marketing' | 'service' | 'retention' },
): Promise<string[]> {
  let q = admin.from('portal_users').select('id').eq('is_active', true);
  q = q.neq('is_deleted', true);
  if (opts.target === 'parents') q = q.eq('role', 'parent');
  else if (opts.target === 'students') q = q.eq('role', 'student');
  else if (opts.target === 'teachers') q = q.eq('role', 'teacher');
  else if (opts.target === 'schools') q = q.eq('role', 'school');
  else q = q.in('role', ['student', 'teacher', 'school', 'parent']);

  if (opts.schoolScope !== null) {
    q = opts.schoolScope.length ? q.in('school_id', opts.schoolScope) : q.in('id', [NO_MATCH]);
  }
  const { data, error } = await allRows(q);
  // An unread list must never pass for an empty one.
  if (error) throw new Error('The list of people could not be read. Nothing was sent.');
  let ids = (data ?? []).map((u: any) => u.id);
  if (opts.purpose === 'marketing' && ids.length) {
    const consented = new Set<string>();
    for (const batch of chunk(ids, 300)) {
      const { data: prefs } = await admin.from('notification_preferences')
        .select('portal_user_id,marketing_emails,email_enabled').in('portal_user_id', batch)
        .eq('marketing_emails', true).eq('email_enabled', true);
      for (const pref of prefs ?? []) consented.add((pref as any).portal_user_id);
    }
    const suppressed = new Set<string>();
    for (const batch of chunk(ids, 300)) {
      const { data: blocks } = await admin.from('marketing_suppressions').select('portal_user_id')
        .in('portal_user_id', batch).in('channel', ['all', 'email', 'in_app'])
        .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);
      for (const block of blocks ?? []) if ((block as any).portal_user_id) suppressed.add((block as any).portal_user_id);
    }
    ids = ids.filter((id) => consented.has(id) && !suppressed.has(id));
  }
  return ids;
}

export const isRealEmail = (e?: string | null) => {
  const x = (e || '').trim().toLowerCase();
  // isInAppEmail treats @rillcod.com as an internal identifier EXCEPT
  // support@rillcod.com, which is a real monitored inbox.
  return !!x && x.includes('@') && !x.endsWith('@noemail.local') && !isInAppEmail(x);
};

export const chunk = <T,>(arr: T[], n: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};

/**
 * Deliver a newsletter to a set of users: upsert in-app deliveries (idempotent on the
 * (newsletter_id, user_id) unique index, chunked so a big blast never exceeds limits), mark the
 * newsletter published, and optionally email recipients who have a real inbox (best-effort).
 */
export async function deliverNewsletter(
  admin: AnySupabase,
  params: { newsletterId: string; userIds: string[]; suppressedUserIds?: string[]; sendEmail?: boolean; purpose?: 'marketing' | 'service' | 'retention' },
): Promise<{ delivered: number; emailed: number; failed: number }> {
  const { newsletterId, userIds } = params;
  const { data: newsletter } = await admin.from('newsletters').select('title,content,purpose,campaign_id,author_id,status,published_at').eq('id', newsletterId).single();
  const purpose = params.purpose || (newsletter as any)?.purpose || 'service';
  let campaignId = (newsletter as any)?.campaign_id || null;
  if (purpose === 'marketing' && !campaignId) {
    const campaignKey = `newsletter_${newsletterId.replace(/-/g, '')}`;
    const { data: campaign } = await admin.from('marketing_campaigns').upsert({
      campaign_key: campaignKey, name: (newsletter as any)?.title || 'Newsletter campaign', purpose,
      status: 'running', owner_id: (newsletter as any)?.author_id || null,
      approved_by: (newsletter as any)?.author_id || null, approved_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    }, { onConflict: 'campaign_key' }).select('id').single();
    campaignId = campaign?.id || null;
    if (campaignId) await admin.from('newsletters').update({ campaign_id: campaignId }).eq('id', newsletterId);
  }
  let delivered = 0;
  if (campaignId && params.suppressedUserIds?.length) {
    for (const batch of chunk(params.suppressedUserIds, 500)) await admin.from('marketing_events').insert(batch.map((uid) => ({
      campaign_id: campaignId, portal_user_id: uid, event_type: 'suppressed', channel: params.sendEmail ? 'email_and_in_app' : 'in_app',
      reason: 'No active marketing permission or customer requested stop', source_id: newsletterId,
    })));
  }

  let failed = 0;

  for (const batch of chunk(userIds, 500)) {
    const rows = batch.map((uid) => ({ newsletter_id: newsletterId, user_id: uid, is_viewed: false, status: 'delivered', campaign_id: campaignId }));
    const { error } = await admin
      .from('newsletter_delivery')
      .upsert(rows, { onConflict: 'newsletter_id,user_id', ignoreDuplicates: true });
    if (error) failed += batch.length; else delivered += batch.length;
    if (!error && campaignId) await admin.from('marketing_events').insert(batch.map((uid) => ({
      campaign_id: campaignId, portal_user_id: uid, event_type: 'sent', channel: params.sendEmail ? 'email_and_in_app' : 'in_app', source_id: newsletterId,
    })));
  }

  await admin.from('newsletters')
    .update({
      status: 'published', scheduled_for: null,
      // Sending again to more people does not make it a new newsletter.
      published_at: ((newsletter as any)?.status === 'published' && (newsletter as any)?.published_at) || new Date().toISOString(),
    })
    .eq('id', newsletterId);

  let emailed = 0;
  if (params.sendEmail && userIds.length) {
    try {
      const nl = newsletter;
      const { notificationsService } = await import('@/services/notifications.service');
      const { buildAnnouncementEmail } = await import('@/lib/email/rillcod-transactional-email');
      const title = (nl as any)?.title || 'Rillcod Technologies Newsletter';
      // The same headings, lists and links as the page itself.
      const bodyHtml = renderMarkdown(String((nl as any)?.content || ''));
      const portalUrl = `${brandContact.siteUrl}/dashboard/newsletters`;
      // Only recipients with a real inbox (student @rillcod logins have none).
      const recipients: { name: string; email: string }[] = [];
      for (const ids of chunk(userIds, 300)) {
        const { data: us } = await admin.from('portal_users').select('id, full_name, email').in('id', ids);
        for (const u of us ?? []) if (isRealEmail((u as any).email)) recipients.push({ name: (u as any).full_name || 'there', email: (u as any).email });
      }
      for (const grp of chunk(recipients, 20)) {
        const results = await Promise.allSettled(grp.map((r) =>
          notificationsService.sendExternalEmail({
            to: r.email,
            subject: title,
            html: buildAnnouncementEmail({ recipientName: r.name, schoolName: 'Rillcod Technologies', announcementTitle: title, body: '', bodyHtml, portalUrl }),
            automated: true, campaignKey: campaignId || undefined, eventType: 'newsletter', referenceId: newsletterId,
          }),
        ));
        emailed += results.filter((x) => x.status === 'fulfilled' && !x.value.providerMessageId?.startsWith('suppressed:')).length;
      }
    } catch {
      /* email is best-effort — in-app delivery already succeeded */
    }
  }
  if (campaignId) await admin.from('marketing_campaigns').update({
    status: 'completed', sent_count: delivered, delivered_count: delivered, suppressed_count: params.suppressedUserIds?.length || 0, updated_at: new Date().toISOString(),
  }).eq('id', campaignId);

  return { delivered, emailed, failed };
}

/**
 * Publish every newsletter whose scheduled_for has passed, delivering to the stored target with
 * the author's school scope. Idempotent (upsert on the delivery unique index) so it's safe to
 * call from any cron — including piggybacking on an existing frequent sweep. Returns how many
 * were published.
 */
export async function publishDueNewsletters(admin: AnySupabase): Promise<{ count: number }> {
  const { data: due } = await admin
    .from('newsletters')
    .select('id, author_id, scheduled_target, scheduled_send_email, purpose, school_id')
    .eq('status', 'scheduled')
    .lte('scheduled_for', new Date().toISOString())
    .limit(50);

  let count = 0;
  for (const nl of due ?? []) {
    const { data: author } = await admin.from('portal_users')
      .select('id, role, school_id').eq('id', (nl as any).author_id).maybeSingle();
    const oneSchool = (author as any)?.role === 'admin' ? (nl as any).school_id as string | null : null;
    const scope = oneSchool ? [oneSchool] : author ? await authorSchoolScope(admin, author as any) : null;
    const target = ((nl as any).scheduled_target || 'all') as NewsletterTarget;
    const purpose = ((nl as any).purpose || 'service') as 'marketing' | 'service' | 'retention';
    const audienceIds = purpose === 'marketing' ? await resolveRecipients(admin, { target, schoolScope: scope, purpose: 'service' }) : [];
    const userIds = await resolveRecipients(admin, { target, schoolScope: scope, purpose });
    const allowed = new Set(userIds);
    const suppressedUserIds = audienceIds.filter((id) => !allowed.has(id));
    if (userIds.length === 0 && purpose !== 'marketing') {
      // Publish anyway so it doesn't loop forever on an empty audience.
      await admin.from('newsletters')
        .update({ status: 'published', published_at: new Date().toISOString(), scheduled_for: null })
        .eq('id', (nl as any).id);
      continue;
    }
    await deliverNewsletter(admin, { newsletterId: (nl as any).id, userIds, suppressedUserIds, sendEmail: (nl as any).scheduled_send_email === true, purpose });
    count++;
  }
  return { count };
}
