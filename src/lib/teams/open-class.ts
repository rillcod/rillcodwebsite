import 'server-only';
import { NextResponse } from 'next/server';
import { isId } from '@/lib/academic/own-plan';
import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import type { TeamRoom } from './term-teams';

/** The class and its term, for an administrator, its own teacher, or a teacher of that school. */
export async function openClass(classId: unknown) {
  const stop = (error: string, status: number) => ({ problem: NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } }), db: null as any, me: null as any, room: null as unknown as TeamRoom });
  if (!isId(classId)) return stop('Choose a class first.', 400);
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return stop('Please sign in.', 401);
  const db = createAdminClient() as any;
  const [{ data: me }, { data: found }] = await Promise.all([
    db.from('portal_users').select('id, role, school_id, is_active, is_deleted').eq('id', user.id).maybeSingle(),
    db.from('classes').select('id, name, teacher_id, school_id, term_id, schools(name), courses!classes_current_course_id_fkey(title)').eq('id', classId).maybeSingle(),
  ]);
  const staff = found && me?.is_active && !me.is_deleted;
  const allowed = staff && (me.role === 'admin' || (me.role === 'teacher' && (found.teacher_id === me.id || (await getTeacherSchoolIds(me.id, me.school_id)).includes(found.school_id))));
  if (!allowed) return stop('Only a teacher of this class can do this.', 403);
  return { problem: null, db, me, room: { id: found.id, name: found.name, school_id: found.school_id, term_id: found.term_id, school: found.schools?.name ?? null, course: found.courses?.title ?? '' } as TeamRoom };
}
