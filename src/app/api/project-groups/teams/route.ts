import { onlyHere } from '@/lib/academic/standing';
import { projectsOfClass, type SetProject } from '@/lib/projects/class-projects';
import { NextRequest, NextResponse } from 'next/server';
import { isId } from '@/lib/academic/own-plan';
import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { teamLink } from '@/lib/practice/link';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { isClosedClass } from '@/lib/classes/naming';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { nextStep, readProgress, TEAM_KINDS } from '@/lib/teams/teams';
import { isReady } from '@/lib/teams/team-work';
import { catchingUp, changeProgress, classLessons, clearUnstarted, inTerm, placeClass, startWithLeaders, stillHere, teamsOf, classNow, type TeamRoom } from '@/lib/teams/term-teams';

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
  return { problem: null, db, me, room: { id: found.id, name: found.name, school_id: found.school_id, term_id: found.term_id, school: found.schools?.name ?? null, course: found.courses?.title ?? '' } as TeamRoom };
}

type Person = { id: string; full_name: string | null; grade: string | null; classes: { name: string } | null };
const learnersOf = (db: any, school: string | null) => db.from('portal_users').select('id, full_name, grade, classes!portal_users_class_id_fkey(name)').eq('school_id', school).eq('role', 'student').eq('is_active', true).or('is_deleted.is.null,is_deleted.eq.false');

/** Every class this person can run teams for, and how far its teams have come. */
async function overview() {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return reply({ error: 'Please sign in.' }, 401);
  const db = createAdminClient() as any;
  const { data: me } = await db.from('portal_users').select('id, role, school_id, is_active, is_deleted').eq('id', user.id).maybeSingle();
  if (!me?.is_active || me.is_deleted || !['admin', 'teacher', 'school'].includes(me.role)) return reply({ error: 'Only teachers can open class teams.' }, 403);
  // A school owner looks at the classes of that school and changes nothing.
  if (me.role === 'school' && !me.school_id) return reply({ data: [] });
  let query = db.from('classes').select('id, name, status, end_date, teacher_id, schools(name), academic_terms(id, is_current, start_date)');
  if (me.role === 'school') query = query.eq('school_id', me.school_id);
  if (me.role === 'teacher') {
    const schools = await getTeacherSchoolIds(me.id, me.school_id);
    query = schools.length ? query.or(`teacher_id.eq.${me.id},school_id.in.(${schools.join(',')})`) : query.eq('teacher_id', me.id);
  }
  const { data: found, error } = await allRows<{ data: any[] | null; error: any }>(query.order('name'));
  if (error) throw error;
  const rooms = (found ?? []).filter((room) => !isClosedClass(room));
  const ids = rooms.map((room) => room.id);
  if (!ids.length) return reply({ data: [] });
  const [learners, groups, set] = await Promise.all([
    allRows<{ data: any[] | null; error: any }>(db.from('portal_users').select('id, class_id').in('class_id', ids).eq('role', 'student').eq('is_active', true).or('is_deleted.is.null,is_deleted.eq.false')),
    allRows<{ data: any[] | null; error: any }>(db.from('project_groups').select('id, class_id, term_id, progress').in('class_id', ids)),
    allRows<{ data: any[] | null; error: any }>(db.from('assignments').select('id, class_id, term_id, title, is_active, curriculum_week_number').in('class_id', ids).eq('assignment_type', 'project')),
  ]);
  if (learners.error) throw learners.error;
  if (groups.error) throw groups.error;
  if (set.error) throw set.error;
  const projects = (set.data ?? []) as SetProject[];
  // Only a project learners can see can have work handed in.
  const work = await fetchRowsByIds<{ assignment_id: string; grade: number | null; status: string | null }>(projects.filter((one) => one.is_active).map((one) => one.id), (batch) => db.from('assignment_submissions').select('id, assignment_id, grade, status').in('assignment_id', batch));
  if (work.error) throw work.error;
  const here = await onlyHere(db, learners.data ?? []);
  return reply({ data: rooms.map((room) => {
    const teams = (groups.data ?? []).filter((team) => team.class_id === room.id && team.term_id === (room.academic_terms?.id ?? null)).map((team) => readProgress(team.progress));
    const last = teams.length ? teams.reduce((low, team) => (team.done.length < low.done.length ? team : low)) : null;
    const steps = teams.reduce((sum, team) => sum + TEAM_KINDS[team.kind].steps.length, 0);
    return {
      id: room.id, name: room.name, school: room.schools?.name ?? '', mine: room.teacher_id === me.id, learners: here.filter((one: any) => one.class_id === room.id).length,
      teams: teams.length, percent: steps ? Math.round((teams.reduce((sum, team) => sum + team.done.length, 0) / steps) * 100) : 0, next: last ? nextStep(last) : null, ready: teams.filter(isReady).length,
      projects: projectsOfClass(projects.filter((one) => one.class_id === room.id && one.term_id === (room.academic_terms?.id ?? null)), work.data),
    };
  }).filter((room) => room.learners > 0).sort((a, b) => Number(b.mine) - Number(a.mine) || Number(b.teams > 0) - Number(a.teams > 0) || a.name.localeCompare(b.name, 'en', { numeric: true })) });
}

/** GET — every class at a glance. GET ?class — this term's teams, with the link each one opens. With &find, learners of the school by name. */
export async function GET(req: NextRequest) {
  try {
    const params = new URL(req.url).searchParams;
    if (!params.has('class')) return await overview();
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
      inTerm(db.from('project_groups').select('id, name, progress, project_group_members(student_id, joined_at, portal_users!project_group_members_student_id_fkey(full_name, grade, is_active, is_deleted))').eq('class_id', room.id), room.term_id).order('name'),
      classNow(db, room.id),
      room.term_id ? db.from('academic_terms').select('term_label').eq('id', room.term_id).maybeSingle() : { data: null, error: null },
      classLessons(db, room.id, room.term_id),
    ]);
    for (const result of [groups, term]) if (result.error) throw result.error;
    const [now, away] = await Promise.all([
      teamsOf(db, learners.map((one) => one.id), room.term_id),
      // Without the register the teams still show; everyone simply has a role.
      catchingUp(db, groups.data.flatMap((team: any) => team.project_group_members.map((one: any) => one.student_id))).catch((error) => { console.error('[teams] register', error); return new Set<string>(); }),
    ]);
    return reply({ data: {
      term: term.data?.term_label ?? '', lessons,
      waiting: learners.filter((one) => !now.has(one.id)).length,
      people: learners.map((one) => ({ id: one.id, name: one.full_name ?? 'Learner', grade: one.grade, waiting: !now.has(one.id) })).sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)),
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
    const { data: team } = await (createAdminClient() as any).from('project_groups').select('class_id, term_id').eq('id', body.team).maybeSingle();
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
      const now = (await teamsOf(db, [child.id], team.term_id)).get(child.id);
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
      const { problem: stop } = await changeProgress(db, body.team, (now) => (TEAM_KINDS[now.kind].steps.some(([key]) => key === body.step)
        ? { progress: { ...now, done: body.done ? [...new Set([...now.done, body.step])] : now.done.filter((key) => key !== body.step), auto: (now.auto ?? []).filter((key) => key !== body.step) } }
        : { problem: 'Choose a step.' }));
      return stop ? reply({ error: stop }, 400) : reply({ data: { ok: true } });
    }
    const { error } = await db.from('project_groups').update(change).eq('id', body.team);
    if (error) throw error;
    return reply({ data: { ok: true } });
  } catch (error) {
    console.error('[teams]', error);
    return reply({ error: 'That could not be saved. Please try again.' }, 500);
  }
}
