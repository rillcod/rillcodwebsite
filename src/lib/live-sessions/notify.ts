import { onlyHere } from '@/lib/academic/standing';
import { buildRillcodTransactionalEmailHtml, escapeHtml } from '@/lib/email/rillcod-transactional-email';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { createAdminClient } from '@/lib/supabase/admin';
import { notificationsService } from '@/services/notifications.service';
import { sendPushNotification } from '@/lib/push';
import { SMTP_FROM_EMAIL } from '@/config/brand';
import { parseLiveTeachingLink } from '@/lib/live-sessions/teaching-link';

type Recipient = { id: string; email: string | null; full_name: string };
type Audience = { program_id?: string | null; school_id?: string | null; notes?: string | null };

/**
 * The learners a live class is for: its own class when it belongs to a class plan, else
 * the programme (kept to the school when a school is set), else the school. One rule for
 * the "planned", "15 minutes" and "live now" notices.
 */
export async function resolveSessionStudents(session: Audience): Promise<Recipient[]> {
  const db = createAdminClient() as any;
  const link = parseLiveTeachingLink(session.notes);
  if (!link && session.program_id) {
    const { data: enrollments } = await allRows(db
      .from('enrollments')
      .select('user_id, portal_users!enrollments_user_id_fkey(id, email, full_name, school_id)')
      .eq('program_id', session.program_id)
      .eq('status', 'active'));
    return onlyHere<Recipient>(db, (enrollments ?? [])
      .map((e: any) => (Array.isArray(e.portal_users) ? e.portal_users[0] : e.portal_users))
      .filter((u: any) => u?.id && (!session.school_id || !u.school_id || u.school_id === session.school_id)));
  }
  if (!link && !session.school_id) return [];
  const { data: users } = await allRows(db
    .from('portal_users')
    .select('id, email, full_name')
    .eq(link ? 'class_id' : 'school_id', link ? link.classId : session.school_id)
    .eq('role', 'student')
    .eq('is_active', true));
  return onlyHere<Recipient>(db, (users ?? []).filter((u: any) => u?.id));
}

function buildScheduledEmail({ name, title, when, dashUrl }: { name: string; title: string; when: string; dashUrl: string }) {
  return buildRillcodTransactionalEmailHtml({
    eyebrow: 'Live class', title,
    bodyHtml: `<p style="margin:0 0 14px;">Hello ${escapeHtml(name)}, a live class is planned for you.</p>`,
    summaryRows: [{ label: 'When', value: when, highlight: true }],
    cta: { href: dashUrl, label: 'See my live classes' },
  });
}

/**
 * Notify the targeted students (programme or school) that a live session has been
 * scheduled. Fire-and-forget — failures are logged, never thrown to the caller.
 */
export async function notifySessionScheduled(session: {
  title: string;
  scheduled_at: string;
  program_id?: string | null;
  school_id?: string | null;
  notes?: string | null;
}): Promise<void> {
  try {
    if (!session?.scheduled_at) return;
    const recipients = await resolveSessionStudents(session);
    if (recipients.length === 0) return;

    const when = new Date(session.scheduled_at).toLocaleString('en-US', {
      weekday: 'short', month: 'short', day: 'numeric',
      hour: 'numeric', minute: '2-digit', hour12: true,
    });
    const dashUrl = `${process.env.NEXT_PUBLIC_APP_URL}/dashboard/live-sessions`;

    for (const user of recipients) {
      if (!user.email) continue;
      notificationsService.sendEmail(user.id, {
        to: user.email,
        subject: `📅 New Session Scheduled: ${session.title}`,
        html: buildScheduledEmail({ name: user.full_name, title: session.title, when, dashUrl }),
        fromName: 'Rillcod Technologies',
        fromEmail: SMTP_FROM_EMAIL,
      }).catch(() => {});
    }
  } catch (e) {
    console.error('[live-session] notifySessionScheduled error:', e);
  }
}

function buildLiveEmail({ name, title, joinUrl }: { name: string; title: string; joinUrl: string }) {
  return buildRillcodTransactionalEmailHtml({
    eyebrow: 'Live now', title, accentColor: '#10b981',
    bodyHtml: `<p style="margin:0 0 14px;">Hello ${escapeHtml(name)}, your class has started. Come in now.</p>`,
    cta: { href: joinUrl, label: 'Join the class' },
  });
}

/**
 * Notify targeted students that a session has gone LIVE — in-app + push + email.
 * Fire-and-forget; failures are logged, never thrown.
 */
export async function notifySessionLive(session: {
  title: string;
  session_url?: string | null;
  program_id?: string | null;
  school_id?: string | null;
  notes?: string | null;
}): Promise<void> {
  try {
    const recipients = await resolveSessionStudents(session);
    if (recipients.length === 0) return;

    const joinUrl = `${process.env.NEXT_PUBLIC_APP_URL}/dashboard/live-sessions`;
    // Our own classroom has no web address of its own; it opens from the live classes page.
    const sessionUrl = /^https?:/i.test(session.session_url ?? '') ? session.session_url! : joinUrl;

    for (const user of recipients) {
      await notificationsService.logNotification(
        user.id,
        '🔴 Session is Live Now!',
        `"${session.title}" has started. Join now.`,
        'info',
      );
      await sendPushNotification(user.id, {
        title: '🔴 Session is Live Now!',
        body: `"${session.title}" has started. Tap to join.`,
        url: joinUrl,
      });
      if (user.email) notificationsService.sendEmail(user.id, {
        to: user.email,
        subject: `🔴 Live Now: ${session.title}`,
        html: buildLiveEmail({ name: user.full_name, title: session.title, joinUrl: sessionUrl }),
        fromName: 'Rillcod Technologies',
        fromEmail: SMTP_FROM_EMAIL,
      }).catch(() => {});
    }
  } catch (e) {
    console.error('[live-session] notifySessionLive error:', e);
  }
}
