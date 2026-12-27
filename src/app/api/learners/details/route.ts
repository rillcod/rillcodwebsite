import { NextRequest, NextResponse } from 'next/server';
import { getStaffContext } from '@/lib/cards/rbac';
import { getIsolatedTeacherContactIds } from '@/lib/crm/scope';
import { requireActiveParent } from '@/lib/parents/access';
import { getParentLinkScope } from '@/lib/parents/links';
import { isTeacherIsolationOn } from '@/lib/server/teacher-scope';
import { waitingChanges } from '@/lib/students/change-requests';
import { readLearnerDetails, roughBirthday, saveLearnerDetails } from '@/lib/students/learner-details';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

/** Who is asking, when they may fill in this learner: the learner, their own parent, or their staff. */
async function mayFill(db: any, learnerId: string): Promise<{ id: string; name: string | null; source: string } | null> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: me } = await db.from('portal_users').select('id, role, full_name, is_active, is_deleted').eq('id', user.id).maybeSingle();
  if (!me || me.is_deleted || me.is_active === false) return null;
  if (me.role === 'student') return me.id === learnerId ? { id: me.id, name: me.full_name, source: 'learner' } : null;
  if (me.role === 'parent') {
    const parent = await requireActiveParent(supabase, db);
    if (!parent.ok) return null;
    const mine = await getParentLinkScope(db, { id: parent.profile.id, email: parent.profile.email });
    return mine.studentUserIds.includes(learnerId) ? { id: me.id, name: me.full_name, source: 'parent' } : null;
  }
  const staff = await getStaffContext();
  if (!staff) return null;
  if (staff.role !== 'admin') {
    const { data: learner } = await db.from('portal_users').select('school_id').eq('id', learnerId).eq('role', 'student').maybeSingle();
    if (!learner?.school_id || !staff.school_ids.includes(learner.school_id)) return null;
    if (staff.role === 'teacher' && await isTeacherIsolationOn(db) && !(await getIsolatedTeacherContactIds(db, staff.id)).has(learnerId)) return null;
  }
  return { id: me.id, name: me.full_name, source: 'staff' };
}

/** What the signed-in learner still has to fill in, or, for one child, the changes still waiting for an answer. */
export async function GET(request: NextRequest) {
  const about = request.nextUrl.searchParams.get('learner_id');
  if (about) {
    const db = createAdminClient();
    if (!UUID.test(about) || !(await mayFill(db, about))) return NextResponse.json({ error: 'You cannot see this learner.' }, { status: 403 });
    return NextResponse.json({ waiting: (await waitingChanges(db, about)).map(({ id, field, from, to, at }) => ({ id, field, from, to, at })) }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return NextResponse.json({ error: 'Please sign in to continue.' }, { status: 401 });
  const have = await readLearnerDetails(createAdminClient(), user.id);
  if (!have) return NextResponse.json({ learner: null });
  return NextResponse.json({ learner: { id: user.id, ...have, date_of_birth: roughBirthday(have.date_of_birth) ? null : have.date_of_birth } }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const learnerId = String(body?.learner_id ?? '');
  if (!UUID.test(learnerId)) return NextResponse.json({ error: 'Choose the learner first.' }, { status: 400 });
  const db = createAdminClient();
  const by = await mayFill(db, learnerId);
  if (!by) return NextResponse.json({ error: 'You cannot change this learner.' }, { status: 403 });
  const text = (value: unknown) => (typeof value === 'string' ? value.slice(0, 120) : null);
  try {
    const done = await saveLearnerDetails(db, learnerId, { full_name: text(body.full_name), gender: text(body.gender), date_of_birth: text(body.date_of_birth) }, by);
    if (!done.saved.length && !done.asked.length) return NextResponse.json({ error: 'Nothing new to save. Check the birthday and try again.' }, { status: 400 });
    return NextResponse.json({ ok: true, ...done });
  } catch (cause) {
    console.error('[learners/details]', cause);
    return NextResponse.json({ error: 'It did not save. Please try again.' }, { status: 500 });
  }
}
