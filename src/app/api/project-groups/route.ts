import { NextRequest, NextResponse } from 'next/server';
import { isId } from '@/lib/academic/own-plan';
import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { teamLink } from '@/lib/practice/link';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { nextStep, readProgress, TEAM_KINDS, teamRoles } from '@/lib/teams/teams';
import { catchingUp, inTerm, stillHere } from '@/lib/teams/term-teams';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const MEMBERS = 'project_group_members(id, student_id, joined_at, portal_users!project_group_members_student_id_fkey(id, full_name, is_active, is_deleted))';
const inOrder = (members: any[]) => members.filter(stillHere).sort((a, b) => a.joined_at.localeCompare(b.joined_at) || a.student_id.localeCompare(b.student_id));

/** The teams a learner is in now: their step, their own role this week, and the page where they work. */
async function myTeams(db: any, me: { id: string }) {
  const { data: rows, error } = await db.from('project_group_members').select('group_id').eq('student_id', me.id);
  if (error) throw error;
  if (!rows.length) return [];
  const { data, error: groupError } = await db.from('project_groups').select(`id, name, class_name, progress, term_id, academic_terms(is_current), ${MEMBERS}`)
    .in('id', rows.map((row: any) => row.group_id)).not('class_id', 'is', null).order('created_at', { ascending: false });
  if (groupError) throw groupError;
  // Last term's team is finished; a holiday class has no term.
  const now = data.filter((team: any) => !team.term_id || team.academic_terms?.is_current);
  const away = await catchingUp(db, now.flatMap((team: any) => team.project_group_members.map((one: any) => one.student_id))).catch(() => new Set<string>());
  return now.map((team: any) => {
    const progress = readProgress(team.progress);
    const members = inOrder(team.project_group_members);
    const roles = teamRoles(progress.kind, members.map((one: any) => ({ away: away.has(one.student_id) })), new Date());
    return {
      id: team.id, name: team.name, className: team.class_name, path: `/my-team/${teamLink(team.id)}`,
      done: progress.done.length, steps: TEAM_KINDS[progress.kind].steps.length, next: nextStep(progress),
      role: roles[members.findIndex((one: any) => one.student_id === me.id)] ?? null, with: members.filter((one: any) => one.student_id !== me.id).map((one: any) => one.portal_users?.full_name?.split(' ')[0] ?? 'Friend'),
    };
  });
}

/** The class teams behind one weekly project, so handed-in work can be read team by team. */
async function teamsOfWork(db: any, me: any, assignment: string) {
  const { data: work, error } = await db.from('assignments').select('class_id, term_id, school_id, classes!assignments_class_id_fkey(teacher_id, term_id)').eq('id', assignment).maybeSingle();
  if (error) throw error;
  if (!work?.class_id) return [];
  const mine = me.role === 'admin' || work.classes?.teacher_id === me.id || (await getTeacherSchoolIds(me.id, me.school_id)).includes(work.school_id);
  if (!mine) return null;
  const { data, error: groupError } = await inTerm(db.from('project_groups').select(`id, name, progress, ${MEMBERS}`).eq('class_id', work.class_id), work.term_id ?? work.classes?.term_id ?? null).order('name');
  if (groupError) throw groupError;
  return data.map((team: any) => ({ ...team, project_group_members: inOrder(team.project_group_members) }));
}

/** What learners made by themselves, newest first, for the people who teach them. */
async function ownWork(db: any, me: any) {
  let schools: string[] | null = null;
  if (me.role !== 'admin') {
    schools = await getTeacherSchoolIds(me.id, me.school_id);
    if (!schools.length) return [];
  }
  const WHO = 'portal_users!inner(id, full_name, school_id, is_deleted, classes!portal_users_class_id_fkey(name))';
  const read = async (table: string, fields: string, who: string) => {
    let query = db.from(table).select(`${fields}, ${WHO.replace('portal_users!inner', `portal_users!${who}!inner`)}`).order('updated_at', { ascending: false }).limit(200);
    if (schools) query = query.in('portal_users.school_id', schools);
    const { data, error } = await query;
    if (error) throw error;
    return data as any[];
  };
  const [code, folio] = await Promise.all([read('lab_projects', 'id, title, language, updated_at', 'lab_projects_user_id_fkey'), read('portfolio_projects', 'id, title, category, updated_at', 'portfolio_projects_user_id_fkey')]);
  return [...code.map((row) => ({ ...row, kind: 'code', about: row.language })), ...folio.map((row) => ({ ...row, kind: 'folio', about: row.category }))]
    .filter((row) => !row.portal_users.is_deleted)
    .map((row) => ({ id: row.id, kind: row.kind, title: row.title ?? 'No title', about: row.about ?? '', at: row.updated_at, learner: row.portal_users.full_name ?? 'Learner', className: row.portal_users.classes?.name ?? '' }))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

/** GET — a learner's own teams. For a teacher: ?assignment_id, the teams of that project's class, or ?work=1, what learners made by themselves. */
export async function GET(req: NextRequest) {
  try {
    const { data: { user } } = await (await createClient()).auth.getUser();
    if (!user) return reply({ error: 'Please sign in.' }, 401);
    const db = createAdminClient() as any;
    const { data: me } = await db.from('portal_users').select('id, role, school_id, is_active, is_deleted').eq('id', user.id).maybeSingle();
    if (!me?.is_active || me.is_deleted) return reply({ error: 'Please sign in.' }, 401);
    if (me.role === 'student') return reply({ success: true, groups: await myTeams(db, me) });
    if (!['admin', 'teacher'].includes(me.role)) return reply({ error: 'Only teachers can open this.' }, 403);
    const params = new URL(req.url).searchParams;
    if (params.get('work') === '1') return reply({ success: true, work: await ownWork(db, me) });
    const assignment = params.get('assignment_id');
    if (!isId(assignment)) return reply({ success: true, groups: [] });
    const groups = await teamsOfWork(db, me, assignment!);
    return groups ? reply({ success: true, groups }) : reply({ error: 'Only a teacher of this class can see its teams.' }, 403);
  } catch (error) {
    console.error('[project-groups]', error);
    return reply({ error: 'The teams could not be loaded. Please try again.' }, 500);
  }
}
