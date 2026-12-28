import { onlyHere } from '@/lib/academic/standing';
import { NextRequest, NextResponse } from 'next/server';
import { ownPlan } from '@/lib/academic/own-plan';
import { bookLink } from '@/lib/practice/link';
import { BOOK_PLAN, courseBook } from '@/lib/server/course-book';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** GET ?plan — what the teacher needs to make this class's book, and the link for parents who print it themselves. */
export async function GET(req: NextRequest) {
  try {
    const found = await ownPlan(new URL(req.url).searchParams.get('plan') ?? '', BOOK_PLAN);
    if (found.problem) return reply({ error: found.problem.error }, found.problem.status);
    const { db, me, plan } = found;
    const [book, { data: learners, error }] = await Promise.all([
      courseBook(db, plan, me.role === 'admin'),
      db.from('portal_users').select('id').eq('class_id', plan.class_id).eq('role', 'student').eq('is_active', true).not('is_deleted', 'is', true),
    ]);
    if (error) throw error;
    return reply({ data: { ...book, learners: (await onlyHere(db, learners ?? [])).length, parents: plan.status === 'published' ? `/book/${bookLink(plan.id)}` : null } });
  } catch (error) {
    console.error('[activity-book]', error);
    return reply({ error: 'The parts of this course could not be loaded. Please try again.' }, 500);
  }
}
