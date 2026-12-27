import { NextRequest, NextResponse } from 'next/server';
import { logAudit } from '@/lib/audit/log';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { publishBlocked } from '@/lib/config/platform-rules';
import { publishProgressReport } from '@/lib/reports/publish-service';
import { queueProgressReportPublicationDelivery } from '@/lib/reports/publication-delivery';
import { getTeacherClassScope } from '@/lib/server/teacher-class-scope';
import { isStaleAcademicSession } from '@/lib/reports/academic-period';
import { fetchAllReportRows } from '@/lib/school-reports/paginated-query';

export const dynamic = 'force-dynamic';

/** Long id lists make the request address too long for the database API. */
const ID_BATCH = 150;
const inBatches = <T,>(items: T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += ID_BATCH) out.push(items.slice(i, i + ID_BATCH));
  return out;
};

function adminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const admin = adminClient();
    const { data: caller, error: callerError } = await admin.from('portal_users').select('id, role, school_id, full_name').eq('id', user.id).single();
    if (callerError) throw callerError;
    if (!caller || !['admin', 'teacher'].includes(caller.role)) {
      return NextResponse.json({ error: 'Only admins and teachers can publish reports' }, { status: 403 });
    }

    const blocked = await publishBlocked(admin, caller.role, 'report');
    if (blocked) return NextResponse.json({ error: blocked, code: 'ADMIN_PUBLISHES' }, { status: 403 });

    const body = await request.json().catch(() => ({}));
    const term = typeof body.term === 'string' && body.term.trim() ? body.term.trim() : null;
    const period =
      typeof body.period === 'string' && body.period.trim()
        ? body.period.trim()
        : typeof body.report_period === 'string' && body.report_period.trim()
          ? body.report_period.trim()
          : null;
    const reportIds: string[] | null = Array.isArray(body.reportIds)
      ? [...new Set(body.reportIds.filter((value: unknown): value is string => typeof value === 'string'))] as string[]
      : null;
    // Require both term + period when filtering by label so years never collide.
    // Without reportIds, refuse unscoped "publish everything" across sessions.
    if (term && !period) {
      return NextResponse.json({
        error: 'report_period (academic year) is required with term so sessions stay isolated.',
      }, { status: 400 });
    } else if ((!term || !period) && !reportIds?.length) {
      return NextResponse.json({
        error: 'Provide reportIds or both term + report_period (academic year) so sessions stay isolated.',
      }, { status: 400 });
    }
    let drafts: any[] = [];
    for (const idBatch of reportIds?.length ? inBatches(reportIds) : [null]) {
      const { data, error: findError } = await fetchAllReportRows<any>((from, to) => {
        let query = admin
          .from('student_progress_reports')
          .select('*')
          .or('is_published.eq.false,is_published.is.null');
        if (term && period) query = query.eq('report_term', term).eq('report_period', period);
        if (idBatch) query = query.in('id', idBatch);
        return query.order('id', { ascending: true }).range(from, to);
      });
      if (findError) throw findError;
      drafts.push(...(data ?? []));
    }

    if (caller.role === 'teacher' && drafts.length > 0) {
      // Same rule as opening one report (canAccessProgressReport): written by this
      // teacher, written for their class, or the learner is in their class now.
      // Judging only by today's class silently dropped drafts of learners who moved.
      const classScope = await getTeacherClassScope(admin as any, caller.id, caller.school_id ?? null);
      const myClasses = new Set(classScope.classIds);
      const undecided = drafts.filter((d) => d.teacher_id !== caller.id && !myClasses.has(d.class_id) && d.student_id);
      const nowInMyClass = new Set<string>();
      for (const batch of inBatches([...new Set(undecided.map((d) => String(d.student_id)))])) {
        const { data: learners, error: learnersError } = await admin.from('portal_users').select('id, class_id').in('id', batch);
        if (learnersError) throw learnersError;
        for (const s of (learners ?? []) as any[]) if (s.class_id && myClasses.has(s.class_id)) nowInMyClass.add(s.id);
      }
      drafts = drafts.filter((d) => d.teacher_id === caller.id || myClasses.has(d.class_id) || nowInMyClass.has(d.student_id));
    }
    if (!drafts.length) return NextResponse.json({ published: 0, skipped: 0, failures: [], message: 'No matching drafts to publish.' });

    const failures: Array<{ id: string; student_name: string | null; issues: string[] }> = [];
    const deliveryWarnings: Array<{ id: string; student_name: string | null; status: string; failures: string[] }> = [];
    const publishedIds: string[] = [];

    for (const draft of drafts as any[]) {
      // A class handoff and the publish transition are one guarded write. A
      // stale draft can therefore never change owner without being published.
      // A finished term keeps the name of the teacher who taught it.
      const isPastTerm = Boolean(draft.report_period) && isStaleAcademicSession(draft.report_term, draft.report_period);
      const ownershipChanges = caller.role === 'teacher' && draft.teacher_id !== caller.id && !isPastTerm
        ? { teacher_id: caller.id, instructor_name: caller.full_name || draft.instructor_name || null }
        : {};
      const result = await publishProgressReport(
        admin,
        draft.id,
        ownershipChanges,
        { expectedUpdatedAt: draft.updated_at ?? null },
      );
      if (!result.ok) failures.push({ id: draft.id, student_name: draft.student_name ?? null, issues: result.issues ?? [result.error] });
      else {
        publishedIds.push(draft.id);
        if (result.newlyPublished && result.report?.student_id) {
          const delivery = await queueProgressReportPublicationDelivery(admin as any, result.report, caller.id);
          if (!['queued', 'no_contacts'].includes(delivery.status)) {
            deliveryWarnings.push({
              id: draft.id,
              student_name: draft.student_name ?? null,
              status: delivery.status,
              failures: delivery.failures,
            });
          }
        }
      }
    }

    if (publishedIds.length) {
      await logAudit(admin as any, {
        action: 'publish_progress_reports', actorId: caller.id, resourceType: 'progress_report',
        newValue: `${(caller as any).full_name ?? caller.role} published ${publishedIds.length} report(s)${term ? ` for ${term}` : ''}${period ? ` (${period})` : ''}`,
        newValues: { published: publishedIds.length, skipped: failures.length, delivery_warnings: deliveryWarnings.length, term, period, reportIds: publishedIds, actor_name: (caller as any).full_name ?? null, actor_role: caller.role },
      });
    }

    return NextResponse.json({
      published: publishedIds.length,
      skipped: failures.length,
      failures,
      deliveryWarnings,
      term,
      message: failures.length
        ? `${publishedIds.length} published; ${failures.length} skipped because they are incomplete or failed validation.`
        : deliveryWarnings.length
          ? `${publishedIds.length} report(s) published; ${deliveryWarnings.length} delivery alert(s) are preserved for recovery.`
          : `${publishedIds.length} report(s) published and delivery alerts queued.`,
    });
  } catch (error: any) {
    console.error('[progress-reports/bulk-publish]', error);
    return NextResponse.json({
      error: 'The complete report set could not be verified for publishing. Nothing was hidden; please try again.',
      code: 'REPORT_BULK_PUBLISH_UNAVAILABLE',
    }, { status: 500 });
  }
}
