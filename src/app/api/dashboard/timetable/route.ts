import { learnerClassIds } from '@/lib/programmes/places';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { onThatDay, shortClass } from '@/lib/timetable/class-times';
import { loadClassTimes } from '@/lib/timetable/load-class-times';
import { schoolCalendarDate } from '@/lib/timetable/sessions-from-slots';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/** Today's lessons for the person signed in. Nothing shows in the holidays, and an old term's list is never shown as today's. */
export async function GET() {
  try {
    const { data: { user } } = await (await createClient()).auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const db = createAdminClient() as any;
    const { data: me } = await db.from('portal_users').select('id, role, school_id, class_id').eq('id', user.id).maybeSingle();
    if (!me) return NextResponse.json({ error: 'Profile not found' }, { status: 404 });

    const scope = me.role === 'teacher' ? { teacherId: me.id }
      : me.role === 'school' && me.school_id ? { schoolId: me.school_id }
        : me.role === 'student' ? { classIds: await learnerClassIds(db, me) } : null;
    const today = schoolCalendarDate();
    const slots = (scope ? await loadClassTimes(db, scope) : []).flatMap((c) => onThatDay(c, today).map((m) => ({
      id: `${c.classId}-${m.start}`, class_id: c.classId, start_time: m.start, end_time: m.end, subject: shortClass(c.name), room: m.room ?? null, school_name: c.school,
    }))).sort((a, b) => a.start_time.localeCompare(b.start_time));
    return NextResponse.json({ slots });
  } catch (error) {
    console.error('Timetable fetch error:', error);
    return NextResponse.json({ error: 'Failed to fetch timetable' }, { status: 500 });
  }
}
