import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { notificationsService } from '@/services/notifications.service';
import { extractCronSecret, isValidCronSecret } from '@/lib/server/cron-auth';
import { runMonitoredCron } from '@/lib/operations/cron-monitor';
import { cronInterval } from '@/lib/operations/cron-registry';
import { fanoutCrons, fanoutFailures } from '@/lib/server/cron-fanout';
import { alertFanoutFailures } from '@/lib/server/cron-fanout-alerts';
import { loadTermWindow } from '@/lib/notifications/term-window';
import { isInAppEmail } from '@/lib/email/rillcod-transactional-email';
import { loadNeedsHelp } from '@/lib/analytics/needs-help';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

const DAILY_RUN_GUARD_KEY = 'cron_daily_recovery_last_run_date';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/i;

function isDeliverableTeacherEmail(email: string | null | undefined): email is string {
  const normalized = String(email || '').trim().toLowerCase();
  // @rillcod.com portal logins are account identifiers, not guaranteed mailboxes.
  // isInAppEmail keeps the one exception: support@rillcod.com is a real inbox.
  return EMAIL_RE.test(normalized) && !isInAppEmail(normalized);
}

/**
 * GET|POST /api/cron/at-risk-students
 *
 * Finds the learners who need help (src/lib/analytics/needs-help.ts: the register, marks and work not
 * handed in) and sends each class teacher one list with the reasons.
 *
 * Bulk queries keep it within the 60s cap. Idempotent per teacher per day via the
 * categorised-email guard. Schedule daily (e.g. 07:00) on cron-job.org.
 */
async function handleRequest(req: NextRequest) {
  if (!isValidCronSecret(extractCronSecret(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const db = adminClient();
  const today = new Date().toISOString().slice(0, 10);

  // Fail closed: this digest is daily even if an external scheduler calls it every few minutes.
  // The database guard survives deploys, restarts, and Redis outages.
  const { data: priorRun, error: guardReadError } = await db
    .from('app_settings')
    .select('value')
    .eq('key', DAILY_RUN_GUARD_KEY)
    .maybeSingle();
  if (guardReadError) {
    console.error('[cron/at-risk-students] daily guard read failed:', guardReadError);
    return NextResponse.json({ error: 'Daily recovery guard unavailable; recovery not started.' }, { status: 503 });
  }
  if (priorRun?.value === today) {
    return NextResponse.json({ skipped: true, reason: 'daily_recovery_already_processed', date: today });
  }
  const { error: guardWriteError } = await db.from('app_settings').upsert({
    key: DAILY_RUN_GUARD_KEY,
    value: today,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'key' });
  if (guardWriteError) {
    console.error('[cron/at-risk-students] daily guard write failed:', guardWriteError);
    return NextResponse.json({ error: 'Daily recovery guard could not be set; recovery not started.' }, { status: 503 });
  }

  // The guard above is now claimed for today. If the work below fails we MUST hand the day
  // back, or a single bad run silently cancels a full day of paid-registration recovery —
  // exactly the trap the master plan (§12.2) warns about: never leave a duplicate-suppression
  // key set permanently without transitioning it on failure.
  const releaseDailyGuard = async (reason: string) => {
    const { error } = await db.from('app_settings').upsert({
      key: DAILY_RUN_GUARD_KEY,
      value: '',
      updated_at: new Date().toISOString(),
    }, { onConflict: 'key' });
    if (error) {
      console.error('[cron/at-risk-students] could not release daily guard after', reason, error);
    } else {
      console.warn('[cron/at-risk-students] released daily guard for retry after', reason);
    }
  };

  // Reuse the old scheduler for revenue-protecting recovery while at-risk email is paused.
  // The onboarding sweep repairs paid registrations and safely fans out integrity work.
  if (process.env.AT_RISK_EMAILS_ENABLED !== 'true') {
    const recovery = await fanoutCrons(req.url, ['onboarding-sweep', 'streak-reminder']);
    // Fan-out must not hide a missing run (§12.1): if a child did not succeed, give the day
    // back so the next scheduler call retries instead of reporting a false success.
    const failed = fanoutFailures(recovery);
    if (failed.length) {
      await releaseDailyGuard(`fan-out failure: ${failed.map(([p, r]) => `${p}=${r}`).join(', ')}`);
      await alertFanoutFailures(db as any, 'at-risk-students', recovery);
      return NextResponse.json({
        success: false,
        repurposed: true,
        job: 'registration_and_payment_recovery',
        recovery,
        date: today,
        error: 'One or more recovery jobs did not succeed; the day was released for retry.',
      });
    }
    return NextResponse.json({
      success: true,
      repurposed: true,
      job: 'registration_and_payment_recovery',
      recovery,
      date: today,
    });
  }

  // Only the intervention digest is seasonal. The recovery fan-out above deliberately runs
  // year-round: families register and pay during the holidays, and that work must not pause.
  // But "no lesson activity in 14 days" is a meaningless risk signal over a term break — it
  // would flag every learner in the school for going on holiday as scheduled.
  try {
    const term = await loadTermWindow(db as any);
    if (!term.inTerm) {
      return NextResponse.json({
        success: true,
        skipped: true,
        reason: 'term_break',
        nextTermStarts: term.nextTermStarts,
        flagged: 0,
        teachers_notified: 0,
      });
    }
  } catch (error) {
    await releaseDailyGuard('academic calendar unavailable');
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Academic calendar unavailable' },
      { status: 503 },
    );
  }

  // The same list a teacher sees on the page, so the message and the page never disagree.
  type Flag = { id: string; name: string; classId: string | null; level: 'medium' | 'high'; reasons: string[] };
  let flags: Flag[];
  try {
    flags = (await loadNeedsHelp(db)).learners.map((one) => ({ ...one, level: one.reasons.length > 1 ? 'high' as const : 'medium' as const }));
  } catch (error) {
    // A broken read must never look like a child in trouble.
    console.error('[cron/at-risk-students] records could not be read:', error);
    await releaseDailyGuard('risk signal query failure');
    return NextResponse.json({ error: 'Risk signals unavailable; no digest sent.' }, { status: 503 });
  }

  if (flags.length === 0) return NextResponse.json({ flagged: 0, teachers_notified: 0 });

  // 4. Resolve each flagged student's class teacher.
  const classIds = Array.from(new Set(flags.map((f) => f.classId).filter(Boolean))) as string[];
  const classTeacher: Record<string, string> = {};
  if (classIds.length) {
    const { data: classes } = await db.from('classes').select('id, teacher_id').in('id', classIds);
    for (const c of (classes ?? []) as any[]) if (c.teacher_id) classTeacher[c.id] = c.teacher_id;
  }

  // Group flagged students by teacher.
  const byTeacher: Record<string, Flag[]> = {};
  let unassigned = 0;
  for (const f of flags) {
    const teacherId = f.classId ? classTeacher[f.classId] : undefined;
    if (!teacherId) { unassigned += 1; continue; }
    (byTeacher[teacherId] ??= []).push(f);
  }

  const teacherIds = Object.keys(byTeacher);
  const teacherInfo: Record<string, { email: string | null; name: string | null }> = {};
  if (teacherIds.length) {
    const { data: teachers } = await db.from('portal_users').select('id, email, full_name').in('id', teacherIds);
    for (const t of (teachers ?? []) as any[]) teacherInfo[t.id] = { email: t.email, name: t.full_name };
  }

  // 5. Notify each teacher — in-app always, email when address + preference allow.
  let teachersNotified = 0;
  let loginOnlyEmailsSkipped = 0;
  for (const teacherId of teacherIds) {
    const list = byTeacher[teacherId].sort((a, b) => (a.level === b.level ? 0 : a.level === 'high' ? -1 : 1));
    const highCount = list.filter((f) => f.level === 'high').length;

    const rows = list.map((f) =>
      `<tr><td style="padding:6px 10px;border-bottom:1px solid #2a2d33;color:#fff;">${f.name}</td>` +
      `<td style="padding:6px 10px;border-bottom:1px solid #2a2d33;color:${f.level === 'high' ? '#f87171' : '#f59e0b'};font-weight:700;text-transform:uppercase;font-size:11px;">${f.level}</td>` +
      `<td style="padding:6px 10px;border-bottom:1px solid #2a2d33;color:#a1a1aa;font-size:12px;">${f.reasons.join('; ')}</td></tr>`,
    ).join('');

    const html = `<p style="font-size:15px;color:#fff;">${list.length} student${list.length > 1 ? 's' : ''} in your class need attention${highCount ? ` (<b style="color:#f87171;">${highCount} high-risk</b>)` : ''}.</p>
      <table width="100%" cellpadding="0" cellspacing="0" style="background:#141618;border:1px solid #2a2d33;border-radius:8px;overflow:hidden;margin:12px 0;">
        <tr><th style="text-align:left;padding:8px 10px;background:#1c1e22;color:#71717a;font-size:11px;text-transform:uppercase;">Student</th><th style="text-align:left;padding:8px 10px;background:#1c1e22;color:#71717a;font-size:11px;text-transform:uppercase;">Risk</th><th style="text-align:left;padding:8px 10px;background:#1c1e22;color:#71717a;font-size:11px;text-transform:uppercase;">Why</th></tr>
        ${rows}
      </table>
      <p style="font-size:12px;color:#71717a;">Reach out, assign support work, or review their progress in the dashboard.</p>`;

    // Per-teacher work is guarded so one teacher's failure never aborts the rest of the digest run.
    try {
      // In-app alert (always)
      await notificationsService.logNotification(
        teacherId,
        `${list.length} student${list.length > 1 ? 's' : ''} need attention`,
        `${highCount ? `${highCount} high-risk. ` : ''}Tap to review at-risk students in your class.`,
        'warning',
      );

      // Email digest (idempotent per teacher per day; respects attendance_alerts pref)
      const info = teacherInfo[teacherId];
      if (isDeliverableTeacherEmail(info?.email)) {
        await notificationsService.sendCategorisedEmail({
          userId: teacherId,
          to: info.email,
          subject: `${list.length} student${list.length > 1 ? 's' : ''} need attention — Rillcod`,
          html,
          category: 'attendance_alerts',
          eventType: 'at_risk_digest',
          referenceId: `${teacherId}:${today}`,
        });
      } else if (info?.email) {
        loginOnlyEmailsSkipped += 1;
        console.warn('[cron/at-risk-students] skipped login-only or invalid teacher email', { teacherId });
      }
      teachersNotified += 1;
    } catch (err) {
      console.error('[cron/at-risk-students] notify failed for teacher', teacherId, err);
    }
  }

  return NextResponse.json({
    flagged: flags.length,
    teachers_notified: teachersNotified,
    unassigned_no_teacher: unassigned,
    login_only_emails_skipped: loginOnlyEmailsSkipped,
  });
}

// Monitored because this is the root of the daily recovery fan-out: it dispatches
// onboarding-sweep and streak-reminder, and onboarding-sweep dispatches four more. Its children
// were watched while it was not, so a failure here could stop seven jobs without an alert.
export async function GET(req: NextRequest) { return runMonitoredCron('at-risk-students', cronInterval('at-risk-students'), () => handleRequest(req)); }
export async function POST(req: NextRequest) { return runMonitoredCron('at-risk-students', cronInterval('at-risk-students'), () => handleRequest(req)); }
