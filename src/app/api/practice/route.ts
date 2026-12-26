import { NextRequest, NextResponse } from 'next/server';
import { isId, ownPlan } from '@/lib/academic/own-plan';
import { classLink } from '@/lib/practice/link';
import { heldStep, levelOf, nextStep, STEP_WORDS } from '@/lib/practice/steps';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** Only an administrator or the class's own teacher. */
async function staffPlan(planId: string, week: number) {
  const stop = (problem: NextResponse) => ({ problem, db: null as any, me: null as any, plan: null as any });
  if (!Number.isInteger(week) || week < 1 || week > 53) return stop(reply({ error: 'Choose a class and a week.' }, 400));
  const found = await ownPlan(planId);
  return found.problem ? stop(reply({ error: found.problem.error }, found.problem.status)) : { problem: null, db: found.db, me: found.me, plan: found.plan };
}

/** GET ?plan&week — the link to share, and who has done the practice. */
export async function GET(req: NextRequest) {
  const params = new URL(req.url).searchParams;
  const week = Number(params.get('week'));
  const { problem, db, plan } = await staffPlan(params.get('plan') ?? '', week);
  if (problem) return problem;
  // Six weeks are enough to see where each learner stands now.
  const { data, error } = await db.from('practice_results').select('student_id, week_number, stars, source, step, portal_users!practice_results_student_id_fkey(grade)')
    .eq('lesson_plan_id', plan.id).lte('week_number', week).gt('week_number', week - 6).order('week_number', { ascending: false });
  if (error) {
    console.error('[practice staff]', error);
    return reply({ error: 'The practice could not be loaded.' }, 500);
  }
  type Row = { student_id: string; week_number: number; stars: number; source: string; step: number | null; portal_users: { grade: string | null } | null };
  const rows = (data ?? []) as Row[];
  const results = rows.filter((row) => row.week_number === week).map(({ student_id, stars, source }) => ({ student_id, stars, source }));
  const standing = [...new Set(rows.map((row) => row.student_id))].flatMap((student_id) => {
    const own = rows.filter((row) => row.student_id === student_id), grade = own[0].portal_users?.grade;
    const history = own.flatMap((row) => (row.step === null ? [] : [row.step]));
    const step = heldStep(history);
    return step === null ? [] : [{ student_id, can: STEP_WORDS[step], next: nextStep(grade, step), level: levelOf(grade, history) }];
  });
  return reply({ data: { path: plan.status === 'published' ? `/practice/${classLink(plan.id, week)}` : null, results, standing } });
}

/** POST { plan, week, student, done } — the teacher saw the work in an exercise book. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const { problem, db, me, plan } = await staffPlan(String(body.plan ?? ''), Number(body.week));
  if (problem) return problem;
  const { data: child } = await db.from('portal_users').select('id').eq('id', isId(body.student) ? body.student : '00000000-0000-0000-0000-000000000000').eq('class_id', plan.class_id).eq('role', 'student').maybeSingle();
  if (!child) return reply({ error: 'This learner is not in the class now.' }, 400);
  const where = { student_id: child.id, lesson_plan_id: plan.id, week_number: Number(body.week) };
  const table = () => db.from('practice_results');
  // A score the child earned in the game is never overwritten or removed by a tap here.
  const { error } = body.done
    ? await table().upsert({ ...where, stars: 5, source: 'book', recorded_by: me.id }, { onConflict: 'student_id,lesson_plan_id,week_number', ignoreDuplicates: true })
    : await table().delete().match({ ...where, source: 'book' });
  if (error) {
    console.error('[practice staff]', error);
    return reply({ error: 'That could not be saved. Please try again.' }, 500);
  }
  return reply({ data: { done: !!body.done } });
}
