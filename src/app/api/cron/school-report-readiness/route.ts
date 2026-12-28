import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { extractCronSecret, isValidCronSecret } from '@/lib/server/cron-auth';
import { runMonitoredCron } from '@/lib/operations/cron-monitor';
import { cronInterval } from '@/lib/operations/cron-registry';
import { termNumberFromLabel } from '@/lib/reports/academic-period';
import { ensureCurrentTermSchoolReportBooks } from '@/lib/school-reports/book-automation';
import { runReportPreflight } from '@/lib/school-reports/preflight';
import {
  classifyReadinessStatus,
  hasSomethingToShow,
  readinessNotificationCopy,
  shouldNotifyReadiness,
} from '@/lib/school-reports/readiness-scan';
import { logAuditEvent } from '@/lib/observability/audit-events';
import { deliverNotificationsOnce } from '@/lib/notifications/deliver-once';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

export async function GET(req: NextRequest) {
  return runMonitoredCron('school-report-readiness', cronInterval('school-report-readiness'), () => handleRequest(req));
}

export async function POST(req: NextRequest) {
  return runMonitoredCron('school-report-readiness', cronInterval('school-report-readiness'), () => handleRequest(req));
}

async function handleRequest(req: NextRequest) {
  if (!isValidCronSecret(extractCronSecret(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = adminClient();
  const today = new Date().toISOString().slice(0, 10);
  const bootstrap = await ensureCurrentTermSchoolReportBooks(supabase);

  const drafts: any[] = [];
  const pageSize = 250;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from('school_performance_reports')
      .select(
        'id,school_id,title,academic_term_id,academic_year,term_label,period_start,period_end,created_by,status,schools(name),academic_terms(term_number)',
      )
      .eq('status', 'draft')
      .order('updated_at', { ascending: false })
      .range(from, from + pageSize - 1);
    if (error) return NextResponse.json({ error: error.message, bootstrap }, { status: 500 });
    const page = data ?? [];
    drafts.push(...page);
    if (page.length < pageSize) break;
  }

  const reportIds = (drafts ?? []).map((row: { id: string }) => row.id);
  const recentLogs: Array<{ report_id: string; status: string; notified_at: string | null; checked_at: string }> = [];
  for (let offset = 0; offset < reportIds.length; offset += 100) {
    const ids = reportIds.slice(offset, offset + 100);
    const { data, error } = await supabase
      .from('school_report_readiness_log')
      .select('report_id,status,notified_at,checked_at')
      .in('report_id', ids)
      .gte('checked_at', `${today}T00:00:00.000Z`)
      .limit(1000);
    if (error) return NextResponse.json({ error: error.message, bootstrap }, { status: 500 });
    recentLogs.push(...(data ?? []));
  }

  let scanned = 0;
  let ready = 0;
  let notified = 0;
  let blocked = 0;
  const errors: string[] = bootstrap.errors.map((message) => `book bootstrap: ${message}`);

  for (const report of drafts ?? []) {
    scanned += 1;
    try {
      const termNumber = Number(
        (Array.isArray(report.academic_terms) ? report.academic_terms[0] : report.academic_terms)?.term_number,
      ) || parseInt(termNumberFromLabel(report.term_label), 10) || 1;
      const preflight = await runReportPreflight(supabase, {
        schoolId: report.school_id,
        academicTermId: report.academic_term_id || '',
        academicYear: report.academic_year,
        termLabel: report.term_label,
        academicTermNumber: termNumber,
        startDate: report.period_start,
        endDate: report.period_end,
      });

      const status = classifyReadinessStatus(preflight);
      if (status === 'ready') ready += 1;
      else blocked += 1;

      const { data: logRow, error: logError } = await supabase
        .from('school_report_readiness_log')
        .insert({
          report_id: report.id,
          school_id: report.school_id,
          academic_term_id: report.academic_term_id,
          status,
          payload: {
            checks: preflight.checks.map((check) => ({ key: check.key, status: check.status })),
            readyToGenerate: preflight.readyToGenerate,
          },
        })
        .select('id')
        .single();

      if (logError) {
        errors.push(`${report.id}: ${logError.message}`);
        continue;
      }

      if (
        hasSomethingToShow(preflight) &&
        shouldNotifyReadiness(report.id, status, recentLogs ?? []) &&
        report.created_by
      ) {
        const schoolName = (report as any).schools?.name || 'School';
        const copy = readinessNotificationCopy({
          schoolName,
          termLabel: report.term_label,
          academicYear: report.academic_year,
          reportId: report.id,
        });

        const now = new Date().toISOString();
        // notified_at is stamped after this write, so a failure between the two
        // leaves the notification sent and the log unmarked — and the next run
        // tells the same person again. Keyed on the readiness status, so a real
        // change in status still notifies while a retry of one does not.
        const delivery = await deliverNotificationsOnce(
          supabase,
          [{
            user_id: report.created_by,
            title: copy.title,
            message: copy.message,
            type: 'success',
            action_url: copy.href,
            is_read: false,
            created_at: now,
            updated_at: now,
          }],
          {
            sourceType: 'report_readiness',
            sourceId: String(report.id),
            version: String(status),
          },
        );
        if (delivery.error) {
          errors.push(`${report.id}: readiness notification failed: ${delivery.error}`);
          continue;
        }

        const { error: notifiedError } = await supabase
          .from('school_report_readiness_log')
          .update({ notified_at: now })
          .eq('id', logRow.id);
        if (notifiedError) {
          errors.push(`${report.id}: notification receipt failed: ${notifiedError.message}`);
          continue;
        }

        logAuditEvent('report.readiness.notify', {
          reportId: report.id,
          schoolId: report.school_id,
          userId: report.created_by,
        });

        notified += 1;
      }
    } catch (err) {
      errors.push(`${report.id}: ${err instanceof Error ? err.message : 'scan failed'}`);
    }
  }

  return NextResponse.json({
    bootstrap,
    scanned,
    ready,
    blocked,
    notified,
    errors: errors.slice(0, 20),
  });
}
