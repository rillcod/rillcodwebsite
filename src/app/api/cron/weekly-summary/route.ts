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
import { hasNews, monthFacts, type MonthFacts } from '@/lib/communication/month-facts';
import { loadRules } from '@/lib/config/platform-rules';
import { helpHoursFor } from '@/lib/special-programs/help-hour-server';

export const dynamic = 'force-dynamic';

const webLink = (value: string) => (/^https:\/\/\S+$/.test(value.trim()) ? value.trim() : '');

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
  let failed = 0;
  const DEADLINE = Date.now() + 50_000;
  const googleLink = await loadRules(supabase as any, 'lms.ops.office').then((r) => webLink(r.google_review_link)).catch(() => '');

  const one = async (parent: (typeof parents)[number]) => {
    const portalUser = parent.portal_users;
    const parentEmail = portalUser?.email;
    if (!parentEmail) return;
    if (await wasSentThisMonth('monthly_summary', parentEmail, periodKey)) { skippedAlreadySent++; return; }

    const scope = await getParentLinkScope(supabase as any, { id: parent.portal_user_id, email: parentEmail });
    if (!scope.studentIds.length) return;
    const { data: studentRows, error } = await supabase.from('students').select('id, full_name, name, user_id').in('id', scope.studentIds);
    if (error) throw new Error(error.message);
    const children = (studentRows ?? []).flatMap((s) => { const userId = optionalStudentPortalUserId(s); return userId ? [{ studentId: s.id, userId, name: studentDisplayName(s) }] : []; });
    if (!children.length) return;
    const { data: accounts, error: accountsError } = await supabase.from('portal_users').select('id, class_id, is_active').in('id', children.map((c) => c.userId));
    if (accountsError) throw new Error(accountsError.message);
    // A child who has left is not written about.
    const here = new Map((accounts ?? []).filter((x) => x.is_active).map((x) => [x.id, x.class_id as string | null]));
    const facts: MonthFacts[] = [];
    for (const child of children) {
      if (!here.has(child.userId)) continue;
      const month = await monthFacts(supabase as any, { ...child, classId: here.get(child.userId) ?? null }, monthStart);
      // A child with nothing on record is a gap in our records, and it would read as "did nothing".
      if (hasNews(month)) facts.push(month);
    }
    if (!facts.length) { skippedNothingToReport++; return; }

    const help = await helpHoursFor(supabase as any, [...here.keys()], now).catch(() => []);
    const { subject, html } = buildMonthlyParentUpdateEmail({ parentFirstName: (portalUser?.full_name || 'there').split(' ')[0], monthLabel, students: facts, help, googleLink });

    // Claimed before it is sent, so two runs cannot both send. No claim on record, no email.
    if (!(await markSentThisMonth('monthly_summary', parentEmail, periodKey))) { failed++; return; }
    const delivered = await notificationsService.sendCategorisedEmail({
      userId: parent.portal_user_id, to: parentEmail, subject, html, category: 'weekly_summary', eventType: 'monthly_summary', referenceId: `${parentEmail}:${periodKey}`,
    });
    // Turned off by the parent, or held: the claim stays, so we do not keep trying.
    if (delivered) sent++; else skippedAlreadySent++;
  };

  // Four families at a time. What does not fit in this run goes on the next morning.
  const queue = [...parents];
  let left = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let parent = queue.shift(); parent; parent = queue.shift()) {
      if (Date.now() > DEADLINE) { left++; continue; }
      // One family that cannot be read never stops the others, and is tried again the next morning.
      try { await one(parent); } catch (cause) { failed++; console.error('[cron/weekly-summary]', parent.portal_user_id, cause); }
    }
  }));

  return NextResponse.json({
    sent,
    skippedAlreadySent,
    skippedNothingToReport,
    failed,
    left,
    audience: parents.length,
    cadence: 'monthly',
    periodKey,
  });
}
