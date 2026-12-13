import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { logAudit } from '@/lib/audit/log';

export const dynamic = 'force-dynamic';

const VALID_TERMS = new Set(['First Term', 'Second Term', 'Third Term', 'Annual']);

/**
 * POST /api/reports/reassign-period
 * Body: { reportIds: string[], targetTerm: string, targetPeriod: string, fromLabel?: string }
 *
 * Safely moves selected student_progress_reports rows to a corrected Term & Academic Session
 * (e.g. moving reports accidentally saved under First Term 2026/2027 back to Third Term 2025/2026).
 * Enforces teacher school-scope so teachers can only move reports for their assigned schools.
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const db = createAdminClient() as any;
    const { data: profile } = await db
      .from('portal_users')
      .select('id, role, school_id, full_name')
      .eq('id', user.id)
      .maybeSingle();

    if (!profile || !['admin', 'teacher'].includes(profile.role)) {
      return NextResponse.json({ error: 'Only admins and teachers can reassign report terms.' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const rawIds: string[] = Array.isArray(body?.reportIds)
      ? Array.from(new Set(body.reportIds.filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0)))
      : [];
    const targetTerm = typeof body?.targetTerm === 'string' ? body.targetTerm.trim() : '';
    const targetPeriod = typeof body?.targetPeriod === 'string' ? body.targetPeriod.trim() : '';
    const fromLabel = typeof body?.fromLabel === 'string' ? body.fromLabel.trim() : null;

    if (rawIds.length === 0) {
      return NextResponse.json({ error: 'Select at least one report to move.' }, { status: 400 });
    }
    if (rawIds.length > 500) {
      return NextResponse.json({ error: 'Please move at most 500 reports at a time.' }, { status: 400 });
    }
    if (!VALID_TERMS.has(targetTerm)) {
      return NextResponse.json({ error: 'Choose a valid term (First Term, Second Term, Third Term, or Annual).' }, { status: 400 });
    }
    if (!/^\d{4}\/\d{4}$/.test(targetPeriod)) {
      return NextResponse.json({ error: 'Academic session must be in YYYY/YYYY format (e.g. 2025/2026).' }, { status: 400 });
    }

    const { data: existingRows, error: fetchErr } = await db
      .from('student_progress_reports')
      .select('id, student_id, school_id, school_name, report_term, report_period')
      .in('id', rawIds);

    if (fetchErr) {
      return NextResponse.json({ error: fetchErr.message }, { status: 500 });
    }

    let allowedRows = (existingRows ?? []) as Array<{
      id: string;
      student_id: string | null;
      school_id: string | null;
      school_name: string | null;
      report_term: string | null;
      report_period: string | null;
    }>;

    if (profile.role === 'teacher') {
      const allowedSchoolIds = new Set(await getTeacherSchoolIds(profile.id, profile.school_id, db));
      const studentIds = allowedRows.map((r) => r.student_id).filter(Boolean) as string[];
      const { data: studentRows } = studentIds.length > 0
        ? await db.from('portal_users').select('id, school_id').in('id', studentIds)
        : { data: [] };
      const studentSchoolMap = new Map<string, string | null>();
      for (const s of (studentRows ?? []) as any[]) {
        if (s?.id) studentSchoolMap.set(s.id, s.school_id ?? null);
      }
      allowedRows = allowedRows.filter((r) => {
        const sid = r.school_id ?? (r.student_id ? studentSchoolMap.get(r.student_id) : null);
        return Boolean(sid && allowedSchoolIds.has(sid));
      });
    }

    if (allowedRows.length === 0) {
      return NextResponse.json({ error: 'No matching reports within your school scope were found.' }, { status: 404 });
    }

    const allowedIds = allowedRows.map((r) => r.id);
    const { error: updateErr } = await db
      .from('student_progress_reports')
      .update({
        report_term: targetTerm,
        report_period: targetPeriod,
        updated_at: new Date().toISOString(),
      })
      .in('id', allowedIds);

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    const schoolNames = Array.from(new Set(allowedRows.map((r) => r.school_name).filter(Boolean)));
    const sourcePeriods = Array.from(
      new Set(allowedRows.map((r) => [r.report_term, r.report_period].filter(Boolean).join(' ')).filter(Boolean)),
    );
    const oldSummary = fromLabel || sourcePeriods.join(', ') || 'Previous term';
    const newSummary = `${targetTerm} ${targetPeriod}`;

    await logAudit(db, {
      action: 'reports_term_reassigned',
      actorId: profile.id,
      resourceType: 'progress_report',
      resourceId: allowedIds[0],
      tableName: 'student_progress_reports',
      oldValue: oldSummary,
      newValue: `${newSummary} (${allowedIds.length} report${allowedIds.length === 1 ? '' : 's'})`,
      newValues: {
        summary: `Moved ${allowedIds.length} report${allowedIds.length === 1 ? '' : 's'}${schoolNames.length === 1 ? ` for ${schoolNames[0]}` : ''} from ${oldSummary} to ${newSummary}`,
        school_name: schoolNames.length === 1 ? schoolNames[0] : null,
        moved_count: allowedIds.length,
        from_period: oldSummary,
        to_term: targetTerm,
        to_period: targetPeriod,
      },
      request: req,
    });

    return NextResponse.json({
      success: true,
      movedCount: allowedIds.length,
      targetTerm,
      targetPeriod,
    });
  } catch (err: any) {
    console.error('[reports/reassign-period] error:', err);
    return NextResponse.json({ error: err?.message || 'Could not reassign report period' }, { status: 500 });
  }
}
