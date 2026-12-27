import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { notificationsService } from '@/services/notifications.service';
import { extractCronSecret, isValidCronSecret } from '@/lib/server/cron-auth';
import { runMonitoredCron } from '@/lib/operations/cron-monitor';
import { cronInterval } from '@/lib/operations/cron-registry';
import { buildMonthlyParentUpdateEmail } from '@/lib/communication/monthly-parent-email';
import { monthlyPeriodKey, markSentThisMonth, wasSentThisMonth } from '@/lib/communication/monthly-send-guard';
import { getParentLinkScope } from '@/lib/parents/links';
import { resolveOptedInUsers } from '@/lib/notifications/opt-in';
import { loadOfficeAutomationControls } from '@/lib/communication/automation-controls';
import { goesNow, loadTermDates, NOT_THIS_WEEK, termWeekOn } from '@/lib/communication/message-timing';
import { loadTermWindow, watToday } from '@/lib/notifications/term-window';
import { optionalStudentPortalUserId, studentDisplayName } from '@/lib/supabase/id-contract';
import { measuredAttendancePercentage } from '@/lib/attendance/policy';

export const dynamic = 'force-dynamic';

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

/** Parent monthly update (uses existing weekly-summary cron + weekly_summary pref). */
export async function GET(req: NextRequest) {
  return runMonitoredCron('weekly-summary', cronInterval('weekly-summary'), () => handleRequest(req));
}

export async function POST(req: NextRequest) {
  return runMonitoredCron('weekly-summary', cronInterval('weekly-summary'), () => handleRequest(req));
}

async function handleRequest(req: NextRequest) {
  if (!isValidCronSecret(extractCronSecret(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = adminClient();
  const now = new Date();
  const monthStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const monthLabel = now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  let periodKey = monthlyPeriodKey(now);

  // The office may pick the weeks. Each picked week is then its own turn, once per parent.
  try {
    const controls = await loadOfficeAutomationControls(supabase as any);
    if (!controls.parent_update_enabled) return NextResponse.json({ success: true, disabled: true, reason: 'parent_update_switch', sent: 0 });
    const timing = controls.timings.parent_update;
    if (!(await goesNow(supabase as any, 'parent_update', timing, now))) return NextResponse.json(NOT_THIS_WEEK);
    const here = timing.weeks.length ? termWeekOn(await loadTermDates(supabase as any), watToday(now)) : null;
    if (here) periodKey = `${here.term.academic_year} ${here.term.term_label} week ${here.week}`;
  } catch (error) {
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'Controls unavailable' }, { status: 503 });
  }

  // Skip the period update during a term break. On the Nigerian termly calendar the holiday
  // weeks carry no lessons, attendance or assignments by design, so a summary sent then can
  // only report an absence of activity that is entirely expected. Resume when term resumes.
  try {
    const term = await loadTermWindow(supabase as any);
    if (!term.inTerm) {
      return NextResponse.json({
        success: true,
        skipped: true,
        reason: 'term_break',
        nextTermStarts: term.nextTermStarts,
        sent: 0,
      });
    }
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Academic calendar unavailable' },
      { status: 503 },
    );
  }

  // Every parent who has not explicitly switched the summary off. Reading
  // `.eq('weekly_summary', true)` off notification_preferences addressed nobody, because
  // rows only exist once a user edits their settings — see lib/notifications/opt-in.
  let parents: Array<{ portal_user_id: string; portal_users: { email?: string; full_name?: string } | null }>;
  try {
    const eligible = await resolveOptedInUsers(supabase as any, { role: 'parent', prefKey: 'weekly_summary' });
    parents = eligible.map((p) => ({
      portal_user_id: p.id,
      portal_users: { email: p.email ?? undefined, full_name: p.full_name ?? undefined },
    }));
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Audience unavailable' },
      { status: 503 },
    );
  }

  let sent = 0;
  let skippedAlreadySent = 0;
  let skippedNothingToReport = 0;
  const DEADLINE = Date.now() + 50_000;

  for (const parent of parents ?? []) {
    if (Date.now() > DEADLINE) break;
    const portalUser = parent.portal_users as { email?: string; full_name?: string } | null;
    const parentEmail = portalUser?.email;
    if (!parentEmail) continue;

    if (await wasSentThisMonth('monthly_summary', parentEmail, periodKey)) {
      skippedAlreadySent++;
      continue;
    }

    const scope = await getParentLinkScope(supabase as any, {
      id: parent.portal_user_id,
      email: parentEmail,
    });
    if (!scope.studentIds.length) continue;

    const { data: studentRows } = await supabase
      .from('students')
      .select('id, full_name, name, user_id')
      .in('id', scope.studentIds);

    const studentSummaries: Array<{ name: string; lessons: number; assignments: number; attendanceRate: number | null; xp: number }> = [];
    for (const student of studentRows ?? []) {
      const portalUserId = optionalStudentPortalUserId(student);
      if (!portalUserId) continue;
      const sName = studentDisplayName(student);

      const [lessons, assignments, attendance, points] = await Promise.all([
        supabase.from('lesson_progress').select('id', { count: 'exact', head: true }).eq('portal_user_id', portalUserId).gte('last_accessed_at', monthStart),
        supabase.from('assignment_submissions').select('id', { count: 'exact', head: true }).eq('portal_user_id', portalUserId).gte('submitted_at', monthStart),
        supabase.from('attendance').select('status').eq('student_id', student.id).gte('created_at', monthStart),
        supabase.from('point_transactions').select('points').eq('portal_user_id', portalUserId).gte('created_at', monthStart),
      ]);

      // Every number below goes into an email a parent reads as fact. A failed query
      // returns count/data null, which renders as a confident "0 lessons, 0 XP" — so
      // drop the child from this month's update rather than report a false zero.
      const readFailure = [lessons, assignments, attendance, points].find((r) => r.error);
      if (readFailure) {
        console.error('[cron/weekly-summary] stat read failed for student', student.id, readFailure.error);
        continue;
      }

      const measuredAttendance = measuredAttendancePercentage(
        attendance.data?.map((a: { status: string }) => a.status) ?? [],
      );
      const attendanceRate = measuredAttendance == null ? null : Math.round(measuredAttendance);
      const xp = (points.data ?? []).reduce((s: number, p: { points?: number }) => s + (Number(p.points) || 0), 0);

      studentSummaries.push({
        name: sName,
        lessons: lessons.count ?? 0,
        assignments: assignments.count ?? 0,
        attendanceRate,
        xp,
      });
    }

    if (!studentSummaries.length) continue;

    // An update where every child shows zero lessons, zero assignments, zero XP and no
    // attendance is not a progress report — it is a data gap wearing one, and it reads to a
    // parent as "your child did nothing this month". The master plan (§8.3) requires flagging
    // the gap rather than narrating it, so stay silent until there is something real to say.
    const hasSomethingToReport = studentSummaries.some(
      (s) => s.lessons > 0 || s.assignments > 0 || s.xp > 0 || s.attendanceRate !== null,
    );
    if (!hasSomethingToReport) {
      skippedNothingToReport++;
      continue;
    }

    const firstName = (portalUser?.full_name || 'there').split(' ')[0];
    const { subject, html } = buildMonthlyParentUpdateEmail({
      parentFirstName: firstName,
      monthLabel,
      students: studentSummaries,
    });

    // Claim the slot before SMTP so a concurrent fanout cannot double-send.
    await markSentThisMonth('monthly_summary', parentEmail, periodKey);

    const delivered = await notificationsService.sendCategorisedEmail({
      userId: parent.portal_user_id,
      to: parentEmail,
      subject,
      html,
      category: 'weekly_summary',
      eventType: 'monthly_summary',
      referenceId: `${parentEmail}:${periodKey}`,
    });

    if (delivered) {
      sent++;
    } else {
      // Preference-blocked / suppressed — leave the durable mark so we do not keep
      // retrying a monthly mail the parent has turned off.
      skippedAlreadySent++;
    }
  }

  return NextResponse.json({
    sent,
    skippedAlreadySent,
    skippedNothingToReport,
    audience: parents.length,
    cadence: 'monthly',
    periodKey,
  });
}
