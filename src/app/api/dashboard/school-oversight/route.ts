import { NextRequest, NextResponse } from 'next/server';
import { loadSchoolMore } from '@/lib/school/load-more';
import { loadSchoolPicture } from '@/lib/school/load-picture';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// GET ?term=2025-3 (&school_id=… for the office): how one school is doing. A school only ever gets its own.
export async function GET(request: NextRequest) {
  try {
    const { data: { user } } = await (await createClient()).auth.getUser();
    if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
    const db = createAdminClient();
    const { data: caller } = await db.from('portal_users').select('role, school_id').eq('id', user.id).maybeSingle();
    if (!caller || !['school', 'admin'].includes(caller.role || '')) return NextResponse.json({ error: 'Only the school and the office can see this.' }, { status: 403 });
    const params = request.nextUrl.searchParams;
    const schoolId = caller.role === 'school' ? caller.school_id : params.get('school_id')?.trim() || caller.school_id;
    if (!schoolId) return NextResponse.json({ error: 'This account is not joined to a school yet. Please write to the Rillcod office.' }, { status: 400 });
    const [data, more] = await Promise.all([loadSchoolPicture(db, schoolId, params.get('term')), loadSchoolMore(db, schoolId)]);
    return data ? NextResponse.json({ data: { ...data, more } }) : NextResponse.json({ error: 'This school could not be found.' }, { status: 404 });
  } catch (cause) {
    console.error('[school-oversight]', cause);
    return NextResponse.json({ error: 'The school page could not be loaded. Please try again.' }, { status: 500 });
  }
}
