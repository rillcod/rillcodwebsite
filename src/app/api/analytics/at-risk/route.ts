import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getTeacherClassScope } from '@/lib/server/teacher-class-scope';
import { loadNeedsHelp, type HelpScope } from '@/lib/analytics/needs-help';

/**
 * Learners who need help now. An admin sees every school or picks one, a teacher sees their own classes,
 * and a school sees only itself. `class_id` makes the list shorter and never opens another class.
 */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const { data: profile } = await supabase.from('portal_users').select('id, role, school_id').eq('id', user.id).single();
  if (!profile || !['admin', 'teacher', 'school'].includes(profile.role)) return NextResponse.json({ error: 'This page is for staff.' }, { status: 403 });

  const schoolId = req.nextUrl.searchParams.get('school_id');
  const classId = req.nextUrl.searchParams.get('class_id');
  try {
    const db = createAdminClient();
    const scope: HelpScope = {};
    if (profile.role === 'admin') { if (schoolId) scope.schoolIds = [schoolId]; }
    else if (profile.role === 'school') scope.schoolIds = profile.school_id ? [profile.school_id] : [];
    else {
      scope.classIds = (await getTeacherClassScope(db, profile.id, profile.school_id)).classIds;
      if (schoolId) scope.schoolIds = [schoolId];
    }
    if (classId) scope.classIds = !scope.classIds || scope.classIds.includes(classId) ? [classId] : [];
    return NextResponse.json({ data: await loadNeedsHelp(db, scope) });
  } catch (error) {
    console.error('[analytics/at-risk]', error);
    return NextResponse.json({ error: 'The records could not be read just now.' }, { status: 503 });
  }
}
