import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { checkOneExam, EXAM_TO_CHECK } from '@/lib/cbt/correct-answers';
import { mayCorrectExam } from '@/lib/cbt/may-correct';

export const dynamic = 'force-dynamic';

/** Works out the answers of one exam again now, instead of waiting for the night. */
export async function POST(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  const db = createAdminClient() as any;
  const { id } = await context.params;
  const [{ data: caller }, { data: exam, error }] = await Promise.all([
    db.from('portal_users').select('id, role, school_id').eq('id', user.id).maybeSingle(),
    db.from('cbt_exams').select(EXAM_TO_CHECK).eq('id', id).maybeSingle(),
  ]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!exam) return NextResponse.json({ error: 'This exam was not found.' }, { status: 404 });
  if (!caller || !(await mayCorrectExam(db, caller, exam))) return NextResponse.json({ error: 'You cannot correct this exam.' }, { status: 403 });
  try {
    return NextResponse.json({ data: await checkOneExam(db, exam, caller.id) });
  } catch (cause) {
    return NextResponse.json({ error: cause instanceof Error ? cause.message : 'The answers were not checked.' }, { status: 500 });
  }
}
