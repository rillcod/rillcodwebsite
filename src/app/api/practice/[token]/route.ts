import { NextRequest, NextResponse } from 'next/server';
import { schemeWeeks } from '@/lib/academic/term-scheme';
import { findLearner } from '@/lib/practice/find-learner';
import { pathFor } from '@/lib/practice/steps';
import { learnerKey, readClassLink, readLearnerKey } from '@/lib/practice/link';
import { lessonActivity } from '@/lib/workbook/lesson-guide';
import { createAdminClient } from '@/lib/supabase/admin';
import { checkCustomRateLimit, getClientIp } from '@/proxies/rateLimit.proxy';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
type Params = { params: Promise<{ token: string }> };

async function openLink(token: string) {
  const link = readClassLink(token);
  if (!link) return null;
  const db = createAdminClient() as any;
  const { data: plan, error } = await db.from('lesson_plans')
    .select('id, class_id, status, plan_data, term_start, classes!lesson_plans_class_id_fkey(name, status), courses!lesson_plans_course_id_fkey(title)').eq('id', link.planId).maybeSingle();
  if (error) throw error;
  if (!plan?.class_id || plan.status !== 'published') return null;
  const week = schemeWeeks(plan.plan_data, plan.term_start).find((item) => item.week === link.week);
  return week ? { db, plan, week } : null;
}
const CLOSED = 'This practice is not open. Please ask the teacher for a new link.';
/** The steps this learner reached in their last weeks, newest first. */
async function pathOf(db: any, child: { id: string; grade: string | null }) {
  const { data, error } = await db.from('practice_results').select('step').eq('student_id', child.id).not('step', 'is', null).order('created_at', { ascending: false }).limit(3);
  if (error) throw error;
  return pathFor(child.grade, (data ?? []).map((row: { step: number }) => row.step));
}
const firstName = (name: string | null) => (name ?? '').trim().split(/\s+/)[0] || 'Friend';

/** What this week's practice is about. It names no learner. */
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const open = await openLink((await params).token);
    if (!open) return reply({ error: CLOSED }, 404);
    return reply({ data: { topic: open.week.topic, week: open.week.week, course: open.plan.courses?.title ?? '', kind: lessonActivity(open.week, { className: open.plan.classes?.name, courseTitle: open.plan.courses?.title }).kind, points: open.week.points.slice(0, 6), ...(open.week.page && { page: { quiz: open.week.page.quiz } }) } });
  } catch (error) {
    console.error('[practice]', error);
    return reply({ error: 'The practice could not be opened. Please try again.' }, 500);
  }
}

/** { name } finds the learner; { learner, stars, step } saves their best for the week. */
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { token } = await params;
    const body = await req.json().catch(() => ({}));
    const naming = typeof body.name === 'string';
    try {
      // A school behind one address plays together, so saving is allowed far more often than guessing names.
      await checkCustomRateLimit(naming
        ? { key: `practice-name:${getClientIp(req)}`, max: 60, window: 600 }
        : { key: `practice-save:${getClientIp(req)}`, max: 300, window: 600 });
    } catch {
      return reply({ error: 'Too many tries. Please wait a few minutes.' }, 429);
    }
    const open = await openLink(token);
    if (!open) return reply({ error: CLOSED }, 404);
    const { db, plan, week } = open;
    const members = () => db.from('portal_users').select('id, full_name, grade').eq('class_id', plan.class_id).eq('role', 'student').eq('is_active', true).not('is_deleted', 'is', true);

    if (naming) {
      const { data, error } = await members();
      if (error) throw error;
      const { found, several } = findLearner<{ id: string; full_name: string | null; grade: string | null }>(body.name.slice(0, 80), data ?? []);
      if (!found) return reply({ error: several ? 'More than one learner has that name. Type the first name and surname.' : 'We could not find that name in this class. Check the spelling, or ask the teacher.' }, 404);
      return reply({ data: { learner: learnerKey(found.id, plan.class_id), name: firstName(found.full_name), path: await pathOf(db, found) } });
    }

    const key = readLearnerKey(String(body.learner ?? ''));
    if (!key || key.classId !== plan.class_id) return reply({ error: 'Please type your name again.', again: true }, 403);
    const { data: child, error: childError } = await members().eq('id', key.studentId).maybeSingle();
    if (childError) throw childError;
    if (!child) return reply({ error: 'Please type your name again.', again: true }, 403);
    if (body.stars === undefined) return reply({ data: { name: firstName(child.full_name), path: await pathOf(db, child) } });

    const stars = Number(body.stars), step = Number(body.step);
    if (!Number.isInteger(stars) || stars < 0 || stars > 5 || !Number.isInteger(step) || step < 0 || step > 3) return reply({ error: 'That score is not right.' }, 400);
    const where = { student_id: child.id, lesson_plan_id: plan.id, week_number: week.week };
    const { data: old, error: oldError } = await db.from('practice_results').select('stars, tries, source, step').match(where).maybeSingle();
    if (oldError) throw oldError;
    const best = Math.max(stars, old?.stars ?? 0);
    const { error } = await db.from('practice_results').upsert({ ...where, stars: best, step: Math.max(step, old?.step ?? 0), tries: (old?.tries ?? 0) + 1, source: old?.source === 'book' ? 'book' : 'online', updated_at: new Date().toISOString() },
      { onConflict: 'student_id,lesson_plan_id,week_number' });
    if (error) throw error;
    return reply({ data: { best } });
  } catch (error) {
    console.error('[practice]', error);
    return reply({ error: 'That could not be saved. Please try again.' }, 500);
  }
}
