import { NextRequest, NextResponse } from 'next/server';
import { applyFill, applySplit, loadSettling } from '@/lib/classes/settle-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

async function office() {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return null;
  const db = createAdminClient() as any;
  const { data: me } = await db.from('portal_users').select('id, role, is_active, is_deleted').eq('id', user.id).maybeSingle();
  return me?.role === 'admin' && me.is_active !== false && !me.is_deleted ? { db, id: me.id as string } : null;
}

/** GET /api/classes/settle: children who belong in another class of the same teacher, and grades big enough for their own. */
export async function GET() {
  const me = await office();
  if (!me) return NextResponse.json({ error: 'Only the office can open this.' }, { status: 403 });
  try {
    const { fills, splits } = await loadSettling(me.db);
    return NextResponse.json({
      fills: fills.map((f) => ({ from: f.from, to: f.to, grade: f.grade, count: f.ids.length })),
      splits: splits.map((s) => ({ key: s.key, school_id: s.school_id, teacher_id: s.teacher_id, grade: s.grade, from: s.from, count: s.ids.length })),
    });
  } catch (cause) {
    console.error('[settle]', cause);
    return NextResponse.json({ error: 'The classes could not be read. Please try again.' }, { status: 500 });
  }
}

/** POST { from } moves the children waiting in one class. POST { split } makes the class for one grade. The plan is worked out again first. */
export async function POST(request: NextRequest) {
  const me = await office();
  if (!me) return NextResponse.json({ error: 'Only the office can do this.' }, { status: 403 });
  const body = await request.json().catch(() => ({}));
  try {
    const { rooms, fills, splits } = await loadSettling(me.db);
    const split = splits.find((one) => one.key === body.split);
    if (split) {
      const done = await applySplit(me.db, split, rooms, me.id);
      return NextResponse.json({ moved: done.moved.length, failed: done.failed.length, class: { id: done.id, name: done.name } });
    }
    const mine = fills.filter((one) => one.from === body.from);
    if (!mine.length) return NextResponse.json({ error: 'This has already been done. Open the page again to see it.' }, { status: 409 });
    let moved = 0, failed = 0;
    for (const fill of mine) { const done = await applyFill(me.db, fill, rooms, me.id); moved += done.moved.length; failed += done.failed.length; }
    return NextResponse.json({ moved, failed });
  } catch (cause) {
    console.error('[settle]', cause);
    return NextResponse.json({ error: 'The children could not be moved. Nothing else was changed. Please try again.' }, { status: 500 });
  }
}
