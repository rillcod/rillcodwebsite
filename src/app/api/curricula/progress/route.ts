import { NextResponse } from 'next/server';
import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { classProgress } from '@/lib/server/class-progress';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/**
 * GET /api/curricula/progress — each open class this term: topics taught, registers, marks and results.
 * An administrator sees every class, a school its own, and a teacher the classes they teach.
 */
export async function GET() {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return reply({ error: 'Please sign in.' }, 401);
    const admin = createAdminClient() as any;
    const { data: me } = await admin.from('portal_users').select('id, role, school_id, is_active, is_deleted').eq('id', user.id).maybeSingle();
    if (!me?.is_active || me.is_deleted || !['admin', 'teacher', 'school'].includes(me.role)) return reply({ error: 'This page is not open to your account.' }, 403);

    const schoolIds: string[] | null = me.role === 'admin' ? null
      : me.role === 'teacher' ? await getTeacherSchoolIds(me.id, me.school_id, admin)
        : me.school_id ? [me.school_id] : [];
    const progress = await classProgress(admin, schoolIds);
    const rows = me.role === 'teacher' ? progress.rows.filter((row) => row.teacherId === me.id) : progress.rows;
    return reply({ data: { ...progress, rows, canEdit: me.role !== 'school' } });
  } catch (error) {
    console.error('[class-progress]', error);
    return reply({ error: 'Class progress could not be loaded. Please try again.' }, 500);
  }
}
