/**
 * GET|POST /api/cron/lead-nurture
 *
 * Runs the professional lead-nurture email conversation for consent-form leads
 * that haven't converted yet. Each run advances eligible leads by at most one
 * step (see lib/crm/lead-nurture). Idempotent + self-pacing — safe to run daily.
 *
 * Auth: cron secret (same scheme as the other cron routes).
 */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { extractCronSecret, isValidCronSecret } from '@/lib/server/cron-auth';
import { processLeadNurture } from '@/lib/crm/lead-nurture';

import { loadOfficeAutomationControls } from '@/lib/communication/automation-controls';
import { goesNow, NOT_THIS_WEEK } from '@/lib/communication/message-timing';
import { runMonitoredCron } from '@/lib/operations/cron-monitor';
import { cronInterval } from '@/lib/operations/cron-registry';
export const dynamic = 'force-dynamic';

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );
}

export async function GET(req: NextRequest) { return runMonitoredCron('lead-nurture', cronInterval('lead-nurture'), () => handle(req)); }
export async function POST(req: NextRequest) { return runMonitoredCron('lead-nurture', cronInterval('lead-nurture'), () => handle(req)); }

async function handle(req: NextRequest) {
  if (!isValidCronSecret(extractCronSecret(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const admin = adminClient();
  try {
    const controls = await loadOfficeAutomationControls(admin as any);
    if (!controls.marketing_enabled || !controls.lead_nurture_enabled) {
      return NextResponse.json({ success: true, disabled: true, reason: !controls.marketing_enabled ? 'marketing_master_switch' : 'lead_nurture_switch', scanned: 0, sent: 0, byStep: {} });
    }
    if (!(await goesNow(admin as any, 'lead_nurture', controls.timings.lead_nurture))) return NextResponse.json(NOT_THIS_WEEK);
  } catch (error) {
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'Controls unavailable' }, { status: 503 });
  }
  const report = { scanned: 0, sent: 0, byStep: {} as Record<string, number> };

  // Active unconverted leads within the ~4-week nurture window.
  const since = new Date(Date.now() - 35 * 86400000).toISOString();
  const { data: leads } = await admin
    .from('form_leads')
    .select('id, email, response_data, submitted_at, matched_parent_id, status')
    .is('matched_parent_id', null)
    .gte('submitted_at', since)
    .order('submitted_at', { ascending: true })
    .limit(200);

  for (const lead of (leads ?? []) as any[]) {
    report.scanned++;
    try {
      const step = await processLeadNurture(admin as any, lead);
      if (step > 0) {
        report.sent++;
        report.byStep[String(step)] = (report.byStep[String(step)] ?? 0) + 1;
      }
    } catch (err) {
      console.error('[cron/lead-nurture] failed for', lead.id, err);
    }
  }

  return NextResponse.json({ success: true, ...report });
}
