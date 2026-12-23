import { NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { isTeacherIsolationOn } from '@/lib/server/teacher-scope';
import { getTeacherClassScope } from '@/lib/server/teacher-class-scope';
import type { SavedRecord } from '@/lib/reports/saved-records';

export const dynamic = 'force-dynamic';

const COLUMNS = 'id, student_id, student_name, section_class, class_id, course_id, course_name, school_id, school_name, report_term, report_period, term_id, teacher_id, is_published, overall_score, updated_at';

/**
 * GET /api/reports/records — every saved report this person may open, in every
 * term, newest first. A teacher keeps the reports they wrote and those of their
 * classes, even after a learner has moved on.
 */
export async function GET() {
  const { data: { user } } = await (await createServerClient()).auth.getUser();
  if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const admin = createAdminClient() as any;
  try {
    const { data: caller, error: callerError } = await admin.from('portal_users').select('id, role, school_id').eq('id', user.id).maybeSingle();
    if (callerError) throw callerError;
    if (!caller || !['admin', 'teacher', 'school'].includes(caller.role)) return NextResponse.json({ error: 'Staff access required.' }, { status: 403 });

    let query = admin.from('student_progress_reports').select(COLUMNS).order('updated_at', { ascending: false });
    if (caller.role === 'school') {
      if (!caller.school_id) return NextResponse.json({ records: [] });
      query = query.eq('school_id', caller.school_id);
    }
    const { data, error } = await allRows<{ data: SavedRecord[] | null; error: any }>(query);
    if (error) throw error;
    let records = data ?? [];

    const ids = records.map((r) => r.student_id).filter(Boolean) as string[];
    const people = await fetchRowsByIds<{ id: string; full_name: string | null; class_id: string | null; school_id: string | null }>(ids, (batch) =>
      admin.from('portal_users').select('id, full_name, class_id, school_id').in('id', batch));
    if (people.error) throw people.error;
    const byId = new Map(people.data.map((p) => [p.id, p]));

    if (caller.role === 'teacher') {
      const wholeSchool = !(await isTeacherIsolationOn(admin));
      const scope = await getTeacherClassScope(admin, caller.id, caller.school_id, wholeSchool);
      const classes = new Set(scope.classIds);
      const schools = new Set(wholeSchool ? scope.assignedSchoolIds : []);
      records = records.filter((r) => {
        const now = byId.get(r.student_id ?? '');
        return r.teacher_id === caller.id || classes.has(r.class_id ?? '') || classes.has(now?.class_id ?? '')
          || schools.has(r.school_id ?? '') || schools.has(now?.school_id ?? '');
      });
    }
    return NextResponse.json({
      records: records.map((r) => ({ ...r, current_name: byId.get(r.student_id ?? '')?.full_name ?? null })),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (cause) {
    console.error('[reports/records]', cause);
    return NextResponse.json({ error: 'Your saved reports could not be loaded. Please try again.' }, { status: 500 });
  }
}
