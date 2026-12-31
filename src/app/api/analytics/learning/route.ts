import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getTeacherClassScope } from '@/lib/server/teacher-class-scope';
import { loadLearningInsights, type InsightScope } from '@/lib/analytics/learning-insights';

/** What learners found hard. An admin sees every school, a teacher their own classes, a school only itself. */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const { data: profile } = await supabase.from('portal_users').select('id, role, school_id').eq('id', user.id).single();
  if (!profile || !['admin', 'teacher', 'school'].includes(profile.role)) return NextResponse.json({ error: 'This page is for staff.' }, { status: 403 });
  try {
    const db = createAdminClient();
    const scope: InsightScope = { sees: profile.role === 'school' ? 'school' : 'staff' };
    if (profile.role === 'school') scope.schoolIds = profile.school_id ? [profile.school_id] : [];
    if (profile.role === 'teacher') {
      scope.classIds = (await getTeacherClassScope(db, profile.id, profile.school_id)).classIds;
      scope.teacherId = profile.id;
    }
    return NextResponse.json({ data: await loadLearningInsights(db, scope, req.nextUrl.searchParams.get('term_id')) });
  } catch (error) {
    console.error('[analytics/learning]', error);
    return NextResponse.json({ error: 'The records could not be read just now.' }, { status: 503 });
  }
}
