import { NextRequest, NextResponse } from 'next/server';
import { isId } from '@/lib/academic/own-plan';
import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { teamLink } from '@/lib/practice/link';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { readProgress, TEAM_KINDS } from '@/lib/teams/teams';
import { catchingUp, classLessons, clearUnstarted, placeClass, startWithLeaders, stillHere, teamsOf, type TeamRoom } from '@/lib/teams/term-teams';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** The class and its term, for an administrator, its own teacher, or a teacher of that school. */
async function openClass(classId: unknown) {
  const stop = (error: string, status: number) => ({ problem: reply({ error }, status), db: null as any, me: null as any, room: null as unknown as TeamRoom });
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
  if (!found.term_id) return stop('This class has no school term, so it has no term teams. You can still create a group yourself.', 400);
  return { problem: null, db, me, room: { id: found.id, name: found.name, school_id: found.school_id, term_id: found.term_id, school: found.schools?.name ?? null, course: found.courses?.title ?? '' } as TeamRoom };
}

type Person = { id: string; full_name: string | null; grade: string | null; classes: { name: string } | null };
const learnersOf = (db: any, school: string | null) => db.from('portal_users').select('id, full_name, grade, classes!portal_users_class_id_fkey(name)').eq('school_id', school).eq('role', 'student').eq('is_active', true).or('is_deleted.is.null,is_deleted.eq.false');

/** GET ?class — this term's teams, with the link each one opens. With &find, learners of the school by name. */
export async function GET(req: NextRequest) {
  try {
    const params = new URL(req.url).searchParams;
    const { problem, db, room } = await openClass(params.get('class'));
    if (problem) return problem;
    const find = params.get('find')?.replace(/[%_,()\\]/g, ' ').trim();
    if (find) {
      if (find.length < 2 || !room.school_id) return reply({ data: [] });
      const { data, error } = await learnersOf(db, room.school_id).ilike('full_name', `%${find.split(/\s+/).join('%')}%`).order('full_name').limit(8);
      if (error) throw error;
      const now = await teamsOf(db, data.map((one: Person) => one.id), room.term_id);
      return reply({ data: (data as Person[]).map((one) => {
        const team = now.get(one.id)?.project_groups;
        return { id: one.id, name: one.full_name ?? 'Learner', grade: one.grade, room: one.classes?.name ?? null, team: team ? { id: team.id, name: team.name } : null };
      }) });
    }
    const [groups, learners, term, lessons] = await Promise.all([
      db.from('project_groups').select('id, name, progress, project_group_members(student_id, joined_at, portal_users!project_group_members_student_id_fkey(full_name, grade, is_active, is_deleted))').eq('class_id', room.id).eq('term_id', room.term_id).order('name'),
      db.from('portal_users').select('id, full_name, grade').eq('class_id', room.id).eq('role', 'student').eq('is_active', true).or('is_deleted.is.null,is_deleted.eq.false'),
      db.from('academic_terms').select('term_label').eq('id', room.term_id).maybeSingle(),
      classLessons(db, room.id, room.term_id),
    ]);
    for (const result of [groups, learners, term]) if (result.error) throw result.error;
    const [now, away] = await Promise.all([
      teamsOf(db, learners.data.map((one: { id: string }) => one.id), room.term_id),
      // Without the register the teams still show; everyone simply has a role.
      catchingUp(db, groups.data.flatMap((team: any) => team.project_group_members.map((one: any) => one.student_id))).catch((error) => { console.error('[teams] register', error); return new Set<string>(); }),
    ]);
    return reply({ data: {
      term: term.data?.term_label ?? '', lessons,
      waiting: learners.data.filter((one: { id: string }) => !now.has(one.id)).length,
      people: learners.data.map((one: Person) => ({ id: one.id, name: one.full_name ?? 'Learner', grade: one.grade, waiting: !now.has(one.id) })).sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)),
      teams: groups.data.map((team: any) => ({
        id: team.id, name: team.name, progress: readProgress(team.progress), path: `/my-team/${teamLink(team.id)}`,
        members: team.project_group_members.filter(stillHere).sort((a: any, b: any) => a.joined_at.localeCompare(b.joined_at) || a.student_id.localeCompare(b.student_id)).map((one: any) => ({ id: one.student_id, name: one.portal_users?.full_name ?? 'Learner', grade: one.portal_users?.grade ?? null, away: away.has(one.student_id) })),
      })),
    } });
  } catch (error) {
    console.error('[teams]', error);
    return reply({ error: 'The teams could not be loaded. Please try again.' }, 500);
  }
}

/** POST { class, leaders } — start one team for each leader, who then choose. POST { class, size, again } — make the teams now instead of waiting for the daily job. `again` mixes teams that have not started. */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { problem, db, me, room } = await openClass(body.class);
    if (problem) return problem;
    if (body.leaders !== undefined) {
      const leaders = [...new Set(Array.isArray(body.leaders) ? body.leaders.filter(isId) : [])] as string[];
      if (leaders.length < 2 || leaders.length > 20) return reply({ error: 'Choose between 2 and 20 leaders.' }, 400);
      const stop = await startWithLeaders(db, room, leaders, me.id);
      return stop ? reply({ error: stop }, 400) : reply({ data: { placed: leaders.length } });
    }
    if (body.again === true) await clearUnstarted(db, room);
    const placed = await placeClass(db, room, { size: Number(body.size) || 5, by: me.id });
    return placed ? reply({ data: { placed } }) : reply({ error: 'Every learner already has a team, or there are too few learners to make one.' }, 400);
  } catch (error) {
    console.error('[teams]', error);
    return reply({ error: 'The teams could not be made. Please try again.' }, 500);
  }
}

/** PATCH { team, step, done }, { team, name } or { team, learner, action } — tick a step, name the team, or add or remove a learner. */
export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    if (!isId(body.team)) return reply({ error: 'Choose a team first.' }, 400);
    const { data: team } = await (createAdminClient() as any).from('project_groups').select('class_id, term_id, progress').eq('id', body.team).maybeSingle();
    const { problem, db, room } = await openClass(team?.class_id);
    if (problem) return problem;
    if (body.learner !== undefined) {
      if (!isId(body.learner) || !['add', 'remove'].includes(body.action)) return reply({ error: 'Choose a learner.' }, 400);
      if (body.action === 'remove') {
        const { error } = await db.from('project_group_members').delete().eq('group_id', body.team).eq('student_id', body.learner);
        if (error) throw error;
        return reply({ data: { ok: true } });
      }
      // A team may mix classes, but never schools.
      const { data: child, error: childError } = await learnersOf(db, room.school_id).eq('id', body.learner).maybeSingle();
      if (childError) throw childError;
      if (!child) return reply({ error: 'This learner is not in this school now.' }, 400);
      const now = team.term_id ? (await teamsOf(db, [child.id], team.term_id)).get(child.id) : undefined;
      if (now?.group_id === body.team) return reply({ data: { ok: true } });
      // One team for the term: joining this one leaves the other.
      const { error } = now
        ? await db.from('project_group_members').update({ group_id: body.team, joined_at: new Date().toISOString(), task_description: null }).eq('id', now.id)
        : await db.from('project_group_members').insert({ group_id: body.team, student_id: child.id });
      if (error) throw error;
      return reply({ data: { ok: true } });
    }
    const change: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body.name === 'string') {
      const name = body.name.replace(/\s+/g, ' ').trim().slice(0, 40);
      if (!name) return reply({ error: 'Type a name for the team.' }, 400);
      change.name = name;
    } else {
      const now = readProgress(team.progress);
      if (!TEAM_KINDS[now.kind].steps.some(([key]) => key === body.step)) return reply({ error: 'Choose a step.' }, 400);
      change.progress = { ...now, done: body.done ? [...new Set([...now.done, body.step])] : now.done.filter((key) => key !== body.step) };
    }
    const { error } = await db.from('project_groups').update(change).eq('id', body.team);
    if (error) throw error;
    return reply({ data: { ok: true } });
  } catch (error) {
    console.error('[teams]', error);
    return reply({ error: 'That could not be saved. Please try again.' }, 500);
  }
}
