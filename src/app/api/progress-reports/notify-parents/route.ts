import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { canAccessProgressReport } from '@/lib/reports/access';
import { queueProgressReportPublicationDelivery } from '@/lib/reports/publication-delivery';
import { logAudit } from '@/lib/audit/log';
import { rateLimitproxy } from '@/proxies/rateLimit.proxy';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BATCH = 100;

/**
 * POST /api/progress-reports/notify-parents
 *
 * Queues parent notifications (Email, WhatsApp, and in-app alerts with
 * verification link) for one or more already-published progress reports using
 * the canonical publication delivery pipeline.
 *
 * Body:
 *   - reportIds?: string[]
 *   - classId?: string (optional alternative: notify all published reports for a class + term + period)
 *   - term?: string
 *   - period?: string
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await createServerClient();
    const { data: { user } } = await auth.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const limited = await rateLimitproxy(request, user.id);
    if (limited) return limited;

    const admin: any = createAdminClient();
    const { data: caller, error: callerError } = await admin
      .from('portal_users')
      .select('id, role, school_id, full_name')
      .eq('id', user.id)
      .maybeSingle();

    if (callerError || !caller || !['admin', 'teacher', 'school'].includes(caller.role)) {
      return NextResponse.json({ error: 'Only authorised staff can notify parents.' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const rawIds: string[] = Array.isArray(body?.reportIds)
      ? body.reportIds.filter((v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v))
      : [];
    const classId = typeof body?.classId === 'string' && UUID_RE.test(body.classId) ? body.classId : null;
    const term = typeof body?.term === 'string' && body.term.trim() ? body.term.trim() : null;
    const period = typeof body?.period === 'string' && body.period.trim() ? body.period.trim() : null;

    let reports: any[] = [];
    if (rawIds.length > 0) {
      const uniqueIds = Array.from(new Set(rawIds)).slice(0, MAX_BATCH);
      const { data, error } = await admin
        .from('student_progress_reports')
        .select('id, student_id, student_name, teacher_id, school_id, class_id, course_name, report_term, report_period, overall_grade, overall_score, is_published, verification_code')
        .in('id', uniqueIds)
        .eq('is_published', true);
      if (error) throw error;
      reports = data ?? [];
    } else if (classId && term && period) {
      const { data: classStudents, error: stuErr } = await admin
        .from('portal_users')
        .select('id')
        .eq('role', 'student')
        .eq('class_id', classId);
      if (stuErr) throw stuErr;
      const studentIds = (classStudents ?? []).map((s: any) => s.id).filter(Boolean);
      if (studentIds.length > 0) {
        const { data, error } = await admin
          .from('student_progress_reports')
          .select('id, student_id, student_name, teacher_id, school_id, class_id, course_name, report_term, report_period, overall_grade, overall_score, is_published, verification_code')
          .in('student_id', studentIds)
          .eq('report_term', term)
          .eq('report_period', period)
          .eq('is_published', true)
          .limit(MAX_BATCH);
        if (error) throw error;
        reports = data ?? [];
      }
    } else {
      return NextResponse.json(
        { error: 'Provide reportIds or classId + term + period.' },
        { status: 400 },
      );
    }

    if (reports.length === 0) {
      return NextResponse.json({
        notified: 0,
        emailQueued: 0,
        whatsappQueued: 0,
        inAppCreated: 0,
        noContacts: 0,
        skipped: 0,
        failures: [],
        message: 'No published reports found for this class and term yet.',
      });
    }

    let notified = 0;
    let emailQueued = 0;
    let whatsappQueued = 0;
    let inAppCreated = 0;
    let noContacts = 0;
    let skipped = 0;
    const failures: Array<{ reportId: string; studentName: string; reason: string }> = [];

    for (const report of reports) {
      if (caller.role === 'school') {
        if (!caller.school_id || caller.school_id !== report.school_id) {
          skipped += 1;
          continue;
        }
      } else if (caller.role === 'teacher') {
        const access = await canAccessProgressReport(admin, caller, report);
        if (!access.ok) {
          skipped += 1;
          continue;
        }
      }

      if (!report.student_id) {
        skipped += 1;
        continue;
      }

      const delivery = await queueProgressReportPublicationDelivery(admin, report, caller.id);
      emailQueued += delivery.emailQueued;
      whatsappQueued += delivery.whatsappQueued;
      inAppCreated += delivery.inAppCreated;

      if (delivery.status === 'no_contacts') {
        noContacts += 1;
      } else if (delivery.status === 'queued' || delivery.status === 'partial') {
        notified += 1;
        if (delivery.failures.length > 0) {
          failures.push({
            reportId: report.id,
            studentName: report.student_name || 'Student',
            reason: delivery.failures.join('; '),
          });
        }
      } else {
        failures.push({
          reportId: report.id,
          studentName: report.student_name || 'Student',
          reason: delivery.failures.join('; ') || 'Could not queue delivery',
        });
      }
    }

    if (notified > 0) {
      await logAudit(admin, {
        action: 'notify_parents_progress_reports',
        actorId: caller.id,
        resourceType: 'progress_report',
        newValue: `${caller.full_name || caller.role} queued parent notifications for ${notified} published report(s)`,
        newValues: {
          notified,
          emailQueued,
          whatsappQueued,
          inAppCreated,
          noContacts,
          skipped,
          classId,
          term,
          period,
        },
      });
    }

    return NextResponse.json({
      notified,
      emailQueued,
      whatsappQueued,
      inAppCreated,
      noContacts,
      skipped,
      failures,
    });
  } catch (err: any) {
    console.error('[progress-reports/notify-parents]', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to notify parents.' },
      { status: 500 },
    );
  }
}
