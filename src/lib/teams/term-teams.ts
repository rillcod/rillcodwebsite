import 'server-only';
import { schemeCoverage, schemeWeeks, taughtWeeks } from '@/lib/academic/term-scheme';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { BEHIND_AFTER, lessonsBehind, type LessonMark } from '@/lib/attendance/behind';
import { freshNames, placeLearners, stepsInWeeks, teamKindFor, readProgress, type Teammate, type TeamProgress } from './teams';
import { hasBegun } from '@/lib/teams/team-work';

/**
 * Class teams for one term. The daily job makes them when the term opens and gives each new learner
 * a team, so nobody has to remember. Teams stay the same until the term ends, then mix again.
 */
export type TeamRoom = { id: string; name: string; school_id: string | null; term_id: string; school: string | null; course: string };
type Joined = { id: string; student_id: string; group_id: string; project_groups: { id: string; name: string; class_id: string; progress: { done?: string[] } | null } };

const LEARNER = 'id, full_name, grade, class_id';
const present = (query: any) => query.eq('role', 'student').eq('is_active', true).or('is_deleted.is.null,is_deleted.eq.false');

/** A learner who has left keeps their record, but the team goes on without them. */
export const stillHere = (one: { portal_users?: { is_active?: boolean | null; is_deleted?: boolean | null } | null }) => !!one.portal_users?.is_active && !one.portal_users.is_deleted;

/** The class team each of these learners is in this term, whichever class made it. */
export async function teamsOf(db: any, learners: readonly string[], term: string): Promise<Map<string, Joined>> {
  const { data, error } = await fetchRowsByIds<Joined>(learners, (batch) => db.from('project_group_members').select('id, student_id, group_id, project_groups!inner(id, name, class_id, progress)').in('student_id', batch).eq('project_groups.term_id', term).not('project_groups.class_id', 'is', null));
  if (error) throw error;
  return new Map(data.map((row) => [row.student_id, row]));
}

/** Where the class is on its scheme of work, and the week each team step goes with. */
export type ClassLessons = { planId: string; next: { week: number; topic: string } | null; stepWeek: Record<string, number>; due: string[] };
export async function classLessons(db: any, classId: string, term: string): Promise<ClassLessons | null> {
  const { data, error } = await db.from('lesson_plans').select('id, course_id, plan_data, sessions_per_week, courses!lesson_plans_course_id_fkey(title), classes!lesson_plans_class_id_fkey(current_course_id)')
    .eq('class_id', classId).eq('term_id', term).eq('status', 'published').order('updated_at', { ascending: false });
  if (error) throw error;
  const plan = data.find((row: any) => row.course_id === row.classes?.current_course_id) ?? data[0];
  if (!plan) return null;
  const held = await db.from('class_lesson_delivery').select('week_number, session_number').eq('lesson_plan_id', plan.id).eq('status', 'delivered');
  if (held.error) throw held.error;
  const weeks = schemeWeeks(plan.plan_data, null, taughtWeeks(held.data, plan.sessions_per_week));
  const next = schemeCoverage({ weeks, currentWeek: null, state: 'undated' }).next;
  const steps = stepsInWeeks(teamKindFor(plan.courses?.title ?? ''), weeks);
  return {
    planId: plan.id, next: next && { week: next.week, topic: next.topic },
    stepWeek: Object.fromEntries(weeks.flatMap((week, i) => steps[i].map((step) => [step.key, week.week]))),
    due: weeks.flatMap((week, i) => (week.taught ? steps[i].map((step) => step.key) : [])),
  };
}

/** Gives a team to every learner of the class who has none. Returns how many were placed. */
export async function placeClass(db: any, room: TeamRoom, options: { size?: number; by?: string | null } = {}): Promise<number> {
  const [learners, groups] = await Promise.all([
    present(db.from('portal_users').select(LEARNER).eq('class_id', room.id)),
    db.from('project_groups').select('id, name, project_group_members(student_id, portal_users!project_group_members_student_id_fkey(is_active, is_deleted))').eq('class_id', room.id).eq('term_id', room.term_id),
  ]);
  if (learners.error) throw learners.error;
  if (groups.error) throw groups.error;
  const now = await teamsOf(db, learners.data.map((one: Teammate) => one.id), room.term_id);
  const waiting = (learners.data as Teammate[]).filter((one) => !now.has(one.id));
  if (!waiting.length || (!groups.data.length && waiting.length < 2)) return 0;
  const teams = groups.data.map((group: any) => ({ id: group.id, name: group.name, members: group.project_group_members.filter(stillHere).length }));
  const made: string[] = [];
  try {
    for (const seat of placeLearners(waiting, teams, options.size ?? 5, room.term_id)) {
      let id = seat.id;
      if (!id) {
        const { data, error } = await db.from('project_groups').insert({
          name: seat.name, class_id: room.id, class_name: room.name, school_id: room.school_id, school_name: room.school, term_id: room.term_id,
          evaluation_type: 'individual', created_by: options.by ?? null, progress: { kind: teamKindFor(room.course), done: [] },
        }).select('id').single();
        if (error) throw error;
        id = data.id as string;
        made.push(id);
      }
      const { error } = await db.from('project_group_members').insert(seat.add.map((one) => ({ group_id: id, student_id: one.id })));
      if (error) throw error;
    }
  } catch (error) {
    // A half-made set would leave empty teams behind.
    if (made.length) await db.from('project_groups').delete().in('id', made);
    throw error;
  }
  return waiting.length;
}

/** One new team for each leader. The leaders then choose, and `placeClass` shares out the rest. */
export async function startWithLeaders(db: any, room: TeamRoom, leaders: readonly string[], by: string): Promise<string | null> {
  const { data: found, error } = await present(db.from('portal_users').select('id').eq('class_id', room.id)).in('id', leaders);
  if (error) throw error;
  if (found.length !== leaders.length) return 'One of the leaders is not in this class now.';
  const started = await db.from('project_groups').select('id, progress').eq('class_id', room.id).eq('term_id', room.term_id);
  if (started.error) throw started.error;
  if (started.data.some((group: any) => hasBegun(group.progress))) return 'The teams have already started their work, so they stay together until the term ends.';
  await clearUnstarted(db, room);
  const { data: left, error: leftError } = await db.from('project_groups').select('name').eq('class_id', room.id).eq('term_id', room.term_id);
  if (leftError) throw leftError;
  const names = freshNames(leaders.length, left.map((group: { name: string }) => group.name));
  const { data: made, error: madeError } = await db.from('project_groups').insert(leaders.map((leader, i) => ({
    name: names[i], class_id: room.id, class_name: room.name, school_id: room.school_id, school_name: room.school, term_id: room.term_id,
    evaluation_type: 'individual', created_by: by, progress: { kind: teamKindFor(room.course), done: [], leader },
  }))).select('id, progress');
  if (madeError) throw madeError;
  const { error: joinError } = await db.from('project_group_members').insert(made.map((group: any) => ({ group_id: group.id, student_id: group.progress.leader })));
  if (joinError) { await db.from('project_groups').delete().in('id', made.map((group: { id: string }) => group.id)); throw joinError; }
  return null;
}

/** Learners who missed or did not finish their last lessons, from the register the teacher already keeps. */
export async function catchingUp(db: any, learners: readonly string[]): Promise<Set<string>> {
  type Mark = LessonMark & { id: string; class_sessions: { session_date: string } };
  const since = new Date(Date.now() - 56 * 86_400_000).toISOString().slice(0, 10);
  const { data, error } = await fetchRowsByIds<Mark>(learners, (batch) => allRows<any>(db.from('attendance')
    .select('id, session_id, user_id, status, needs_help, class_sessions!attendance_session_id_fkey!inner(session_date)').in('user_id', batch).gte('class_sessions.session_date', since)));
  if (error) throw error;
  const newest = [...new Map(data.map((mark) => [mark.session_id as string, mark.class_sessions.session_date]))].sort((a, b) => b[1].localeCompare(a[1])).map(([id]) => id);
  return new Set([...lessonsBehind(data, newest)].filter(([, count]) => count >= BEHIND_AFTER).map(([id]) => id));
}

/** Undo this term's teams for one class, but never a team that has started its work. */
export async function clearUnstarted(db: any, room: TeamRoom): Promise<void> {
  const { data: learners, error } = await present(db.from('portal_users').select('id').eq('class_id', room.id));
  if (error) throw error;
  const now = await teamsOf(db, learners.map((one: { id: string }) => one.id), room.term_id);
  const free = [...now.values()].filter((row) => !hasBegun(row.project_groups.progress)).map((row) => row.id);
  if (free.length) { const { error: leave } = await db.from('project_group_members').delete().in('id', free); if (leave) throw leave; }
  const { data: groups, error: groupError } = await db.from('project_groups').select('id, project_group_members(id)').eq('class_id', room.id).eq('term_id', room.term_id);
  if (groupError) throw groupError;
  const empty = groups.filter((group: any) => !group.project_group_members.length).map((group: { id: string }) => group.id);
  if (empty.length) { const { error: gone } = await db.from('project_groups').delete().in('id', empty); if (gone) throw gone; }
}

/** The daily job: every class being taught this term has teams, and nobody is left out. */
export async function makeTermTeams(db: any, today: string): Promise<{ classes: number; learners: number; failed: number }> {
  const { data: plans, error } = await allRows<any>(db.from('lesson_plans')
    .select('id, term_id, courses!lesson_plans_course_id_fkey(title), classes!lesson_plans_class_id_fkey!inner(id, name, status, school_id, term_id, schools(name)), academic_terms!inner(start_date, end_date)')
    .eq('status', 'published').lte('academic_terms.start_date', today).gte('academic_terms.end_date', today));
  if (error) throw error;
  const rooms = new Map<string, TeamRoom>();
  for (const plan of plans ?? []) {
    const room = plan.classes;
    if (room.status !== 'active' || room.term_id !== plan.term_id || rooms.has(room.id)) continue;
    rooms.set(room.id, { id: room.id, name: room.name, school_id: room.school_id, term_id: plan.term_id, school: room.schools?.name ?? null, course: plan.courses?.title ?? '' });
  }
  const done = { classes: 0, learners: 0, failed: 0 };
  const one = async (room: TeamRoom) => {
    try {
      const placed = await placeClass(db, room);
      if (placed) { done.classes += 1; done.learners += placed; }
    } catch (problem) {
      // One class must not stop the others.
      done.failed += 1;
      console.error('[term teams]', room.id, problem);
    }
  };
  // A few classes at a time, so the first day of term takes seconds.
  const list = [...rooms.values()];
  for (let i = 0; i < list.length; i += 6) await Promise.all(list.slice(i, i + 6).map(one));
  return done;
}

/**
 * Changes how far a team has come. A learner's phone and the teacher may save at the same moment, so
 * a change is written only over what was read, and tried again when somebody else was first.
 */
export async function changeProgress(db: any, id: string, change: (now: TeamProgress) => { progress?: TeamProgress; problem?: string }): Promise<{ progress?: TeamProgress; problem?: string }> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { data: team, error } = await db.from('project_groups').select('progress, updated_at').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!team) return { problem: 'This team is not there any more. Ask your teacher for a new link.' };
    const next = change(readProgress(team.progress));
    if (!next.progress) return next;
    const saved = await db.from('project_groups').update({ progress: next.progress, updated_at: new Date().toISOString() }).eq('id', id).eq('updated_at', team.updated_at).select('id');
    if (saved.error) throw saved.error;
    if (saved.data.length) return next;
  }
  throw new Error('This team is being saved by too many people at once.');
}
