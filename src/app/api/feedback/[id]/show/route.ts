import { NextRequest, NextResponse } from 'next/server';
import { logAudit } from '@/lib/audit/log';
import { carriesName, firstName, learnerLabel, REVIEWERS, wordsProblem } from '@/lib/reviews/reviews';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };
const say = (error: string, status: number) => NextResponse.json({ error }, { status });

async function open(id: string) {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return null;
  const db = createAdminClient() as any;
  const [{ data: me }, { data: row }] = await Promise.all([
    db.from('portal_users').select('id, role, is_active').eq('id', user.id).maybeSingle(), db.from('feedback').select('*').eq('id', id).maybeSingle(),
  ]);
  return me?.is_active && row ? { db, me, row, admin: me.role === 'admin', writer: row.user_id === me.id } : null;
}

/** The office puts the words of a parent or a learner on the website. { words } may be a shorter cut of what they wrote. */
export async function POST(req: NextRequest, context: Ctx) {
  const at = await open((await context.params).id);
  if (!at?.admin) return say('Only the office can do this.', 403);
  const { db, me, row } = at;
  const by = REVIEWERS[row.user_role];
  if (row.type !== 'praise' || !by) return say('Only a thank you from a parent or a learner can go on the website.', 400);
  if (row.share_ok !== true) return say('They did not say we may show it.', 400);
  const { data: writer, error: writerError } = await db.from('portal_users').select('full_name, grade').eq('id', row.user_id).maybeSingle();
  if (writerError) return say('Their account could not be read. Please try again.', 500);
  const name = by === 'learner' ? learnerLabel(writer?.grade) : firstName(row.user_name);
  if (!name) return say('This parent has no first name on their account.', 400);
  const words = String((await req.json().catch(() => ({}))).words ?? row.message).replace(/\s+/g, ' ').trim();
  const problem = wordsProblem(row.message, words);
  if (problem) return say(problem, 400);
  if (by === 'learner' && (carriesName(words, writer?.full_name) || carriesName(words, row.user_name))) return say('The child’s name is in these words. Cut it out and put … in its place.', 400);
  const { error } = await db.from('shown_reviews').upsert({ feedback_id: row.id, first_name: name, said_by: by, rating: row.rating, words, written_on: String(row.created_at).slice(0, 10), shown_by: me.id, shown_at: new Date().toISOString() });
  if (error) return say('It was not put on the website. Please try again.', 500);
  await logAudit(db, { action: 'review_shown', actorId: me.id, resourceType: 'feedback', resourceId: row.id, tableName: 'shown_reviews', recordId: row.id, newValues: { words } });
  return NextResponse.json({ ok: true, shown: words });
}

/** Takes it off: the office, or the person who wrote it. When they do it themselves, we may not show it again. */
export async function DELETE(_req: NextRequest, context: Ctx) {
  const at = await open((await context.params).id);
  if (!at || (!at.admin && !at.writer)) return say('You cannot change this.', 403);
  const { error } = await at.db.from('shown_reviews').delete().eq('feedback_id', at.row.id);
  if (error) return say('It is still there. Please try again.', 500);
  if (at.writer) await at.db.from('feedback').update({ share_ok: false }).eq('id', at.row.id);
  await logAudit(at.db, { action: 'review_taken_off', actorId: at.me.id, resourceType: 'feedback', resourceId: at.row.id, tableName: 'shown_reviews', recordId: at.row.id });
  return NextResponse.json({ ok: true });
}
