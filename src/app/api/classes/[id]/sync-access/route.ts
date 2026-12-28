import { allRows } from '@/lib/supabase/fetch-all-rows';
import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createEngagementAdminClient } from '@/lib/supabase/admin';
import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { syncStudentAccessAndAllocation } from '@/lib/students/student-access-sync';
import { loadStandings } from '@/lib/academic/standing';
import { logAudit } from '@/lib/audit/log';

export const dynamic = 'force-dynamic';

/**
 * POST /api/classes/[id]/sync-access
 * Aligns all active students in a class to the current session, retires stale old
 * programme allocations so old exams never bleed, and repairs Supabase Auth readiness
 * so students can log in and take exams immediately without manual password resets.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();
    if (authErr || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const admin = createEngagementAdminClient();
    const { data: caller } = await admin
      .from('portal_users')
      .select('id, role, school_id')
      .eq('id', user.id)
      .maybeSingle();

    if (!caller || !['admin', 'teacher'].includes(caller.role)) {
      return NextResponse.json({ error: 'Staff access required' }, { status: 403 });
    }

    const { id: classId } = await context.params;
    const { data: cls } = await admin
      .from('classes')
      .select('id, name, school_id, teacher_id, academic_offerings:academic_offering_id(enrollment_type)')
      .eq('id', classId)
      .maybeSingle();

    if (!cls) {
      return NextResponse.json({ error: 'Class not found' }, { status: 404 });
    }

    if (caller.role === 'school' && caller.school_id !== cls.school_id) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }
    if (caller.role === 'teacher' && cls.teacher_id !== caller.id) {
      const allowedSchools = await getTeacherSchoolIds(caller.id, caller.school_id);
      if (!cls.school_id || !allowedSchools.includes(cls.school_id)) {
        return NextResponse.json({ error: 'Access denied' }, { status: 403 });
      }
    }

    const body = await request.json().catch(() => ({}));
    let targetStudentIds: string[] = Array.isArray(body?.studentIds)
      ? body.studentIds.filter((x: unknown): x is string => typeof x === 'string' && x.length > 0)
      : [];

    if (targetStudentIds.length === 0) {
      const { data: directRows, error: directError } = await admin
        .from('portal_users')
        .select('id, class_id, is_active, created_at, metadata, enrollment_type')
        .eq('class_id', classId)
        .eq('role', 'student')
        .neq('is_active', false)
        .or('is_deleted.is.null,is_deleted.eq.false');
      if (directError) throw new Error(directError.message);
      const standings = await loadStandings(admin, directRows ?? []);

      // Only learners here this year. Someone who left, or whom nobody has checked, is never let in quietly.
      targetStudentIds = (directRows ?? [])
        .filter((row) => standings.get(row.id) === 'confirmed_current')
        .map((row) => row.id);
    }

    const result = await syncStudentAccessAndAllocation(admin as any, {
      studentIds: targetStudentIds,
      classId,
      actorId: caller.id,
      syncAuth: true,
    });

    await logAudit(admin as any, {
      action: 'class_access_synced',
      actorId: caller.id,
      resourceType: 'class',
      resourceId: classId,
      tableName: 'classes',
      newValue: `${cls.name || 'Class'} · ${targetStudentIds.length} students synced`,
      newValues: {
        summary: `Synced learning & exam access for ${targetStudentIds.length} students in ${cls.name || 'class'}`,
        class_name: cls.name ?? null,
        students_synced: targetStudentIds.length,
      },
      request,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message ?? 'Internal error' }, { status: 500 });
  }
}
