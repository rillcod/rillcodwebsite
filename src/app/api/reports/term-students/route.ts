import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadTermStudents } from '@/lib/server/load-term-students';

export const dynamic = 'force-dynamic';

/**
 * GET /api/reports/term-students?term=Third Term&period=2025/2026[&include_roster=1]
 *
 * Everyone who had a result (published or draft) in that term, with the class
 * they were in then, even if they have changed class or school since.
 */
export async function GET(request: NextRequest) {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const term = params.get('term')?.trim() ?? '';
  const period = params.get('period')?.trim() ?? '';
  if (!term || !period) return NextResponse.json({ error: 'Choose a term and an academic year.' }, { status: 400 });

  try {
    const admin = createAdminClient() as any;
    const { data: caller, error } = await admin
      .from('portal_users').select('id, role, school_id').eq('id', user.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!caller || !['admin', 'teacher', 'school'].includes(caller.role)) {
      return NextResponse.json({ error: 'Staff access required' }, { status: 403 });
    }
    const students = await loadTermStudents(admin, caller, { term, period }, {
      includeRoster: params.get('include_roster') === '1',
    });
    return NextResponse.json({ students, total: students.length }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (cause) {
    console.error('[reports/term-students]', cause);
    return NextResponse.json({ error: 'The results for this term could not be loaded. Please try again.' }, { status: 500 });
  }
}
