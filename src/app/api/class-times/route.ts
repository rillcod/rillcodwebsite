import { NextRequest, NextResponse } from 'next/server';
import { canAccessSchool } from '@/lib/auth/school-scope';
import { learnerClassIds } from '@/lib/programmes/places';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { clashesFor, meetingsProblem, sayClash, type Meeting } from '@/lib/timetable/class-times';
import { loadClassTimes } from '@/lib/timetable/load-class-times';
import { saveClassTimes } from '@/lib/timetable/save-class-times';
import { schoolCalendarDate } from '@/lib/timetable/sessions-from-slots';
import { openPrivateHours } from '@/lib/special-programs/private-bookings';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function caller() {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return null;
  const { data } = await createAdminClient().from('portal_users').select('id, role, school_id, class_id, is_active').eq('id', user.id).maybeSingle();
  return data && data.is_active !== false ? data : null;
}

/** GET: when the classes this person may see meet. Staff also get what the system already knows about classes with no time. */
export async function GET(req: NextRequest) {
  const me = await caller();
  if (!me) return reply({ error: 'Please sign in again.' }, 401);
  const db = createAdminClient() as any;
  const classId = req.nextUrl.searchParams.get('class_id');
  try {
    if (me.role === 'student') return reply({ data: await loadClassTimes(db, { classIds: await learnerClassIds(db, me as any) }) });
    if (me.role === 'school') return reply({ data: me.school_id ? await loadClassTimes(db, { schoolId: me.school_id }) : [] });
    if (me.role !== 'admin' && me.role !== 'teacher') return reply({ error: 'The timetable is not open to this account.' }, 403);
    if (classId) {
      const { data: klass } = await db.from('classes').select('school_id, teacher_id').eq('id', classId).maybeSingle();
      if (!klass || (klass.teacher_id !== me.id && !(await canAccessSchool(me.id, me, klass.school_id)))) return reply({ error: 'That class is not one of yours.' }, 403);
      return reply({ data: await loadClassTimes(db, { classIds: [classId] }, { guesses: true }) });
    }
    const [data, open] = await Promise.all([loadClassTimes(db, me.role === 'teacher' ? { teacherId: me.id } : {}, { guesses: true }), openPrivateHours(db)]);
    return reply({ data, open: me.role === 'teacher' ? open.filter((h) => h.teacherId === me.id) : open });
  } catch (error) {
    console.error('[class-times] read', error);
    return reply({ error: 'The timetable could not be opened. Please try again.' }, 500);
  }
}

/** PUT { classes: [{ classId, meetings }] }: staff say when classes meet. No meetings means the class has no fixed time. */
export async function PUT(req: NextRequest) {
  const me = await caller();
  if (!me || (me.role !== 'admin' && me.role !== 'teacher')) return reply({ error: 'Only staff can change lesson times.' }, 403);
  const body = await req.json().catch(() => null);
  const wanted: Array<{ classId: string; meetings: Meeting[] }> = Array.isArray(body?.classes) ? body.classes : [];
  if (!wanted.length || wanted.length > 100) return reply({ error: 'Choose a class first.' }, 400);
  const db = createAdminClient() as any;
  const saved: string[] = [];
  const failed: Array<{ classId: string; error: string }> = [];
  for (const { classId, meetings } of wanted) {
    const problem = Array.isArray(meetings) ? meetingsProblem(meetings) : 'Choose a day.';
    if (problem) { failed.push({ classId, error: problem }); continue; }
    try {
      const { data: klass } = await db.from('classes').select('id, name, school_id, teacher_id').eq('id', classId).maybeSingle();
      if (!klass || (klass.teacher_id !== me.id && !(await canAccessSchool(me.id, me, klass.school_id)))) { failed.push({ classId, error: 'That class is not one of yours.' }); continue; }
      if (klass.teacher_id && meetings.length) {
        // Read afresh for each class, so two classes saved together are checked against each other too.
        const week = await loadClassTimes(db, { teacherId: klass.teacher_id });
        const own = week.find((c) => c.classId === classId);
        const clash = own && clashesFor(own, meetings, week, schoolCalendarDate()).find((x) => !x.together);
        if (own && clash) { failed.push({ classId, error: `${own.name} was not saved. ${sayClash(own.teacher, clash)}` }); continue; }
      }
      await saveClassTimes(db, klass, meetings, me.id);
      saved.push(classId);
    } catch (error) {
      console.error('[class-times] save', classId, error);
      failed.push({ classId, error: 'The time was not saved. Please try again.' });
    }
  }
  return reply({ saved, failed, error: saved.length ? undefined : failed[0]?.error }, saved.length ? 200 : 400);
}
