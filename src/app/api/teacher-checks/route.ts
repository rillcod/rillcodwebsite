import { NextRequest, NextResponse } from 'next/server';
import { logAudit } from '@/lib/audit/log';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { checksProblem } from '@/lib/teachers/checks';
import { schoolCalendarDate } from '@/lib/timetable/sessions-from-slots';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** Only the office reads or writes these. */
async function office() {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return null;
  const db = createAdminClient() as any;
  const { data: me } = await db.from('portal_users').select('id, role, is_active, is_deleted').eq('id', user.id).maybeSingle();
  return me?.role === 'admin' && me.is_active && !me.is_deleted ? { db, me } : null;
}

/** GET ?teacher= : that teacher's checks. Without it: the kinds on record for every teacher. */
export async function GET(req: NextRequest) {
  const at = await office();
  if (!at) return reply({ error: 'Only the office sees this.' }, 403);
  const teacher = req.nextUrl.searchParams.get('teacher');
  let query = at.db.from('teacher_checks').select(teacher ? 'kind, done_on, note' : 'teacher_id, kind').order('kind');
  if (teacher) query = query.eq('teacher_id', teacher);
  const { data, error } = await query.limit(1000);
  return error ? reply({ error: 'The checks did not load.' }, 500) : reply({ data });
}

/** PUT { teacher, checks: [{ kind, done_on, note }] } saves exactly what is ticked. */
export async function PUT(req: NextRequest) {
  const at = await office();
  if (!at) return reply({ error: 'Only the office changes this.' }, 403);
  const body = await req.json().catch(() => ({}));
  const read = checksProblem(body.checks, schoolCalendarDate());
  if ('problem' in read) return reply({ error: read.problem }, 400);
  const { data: teacher } = await at.db.from('portal_users').select('id').eq('id', String(body.teacher ?? '')).eq('role', 'teacher').maybeSingle();
  if (!teacher) return reply({ error: 'This teacher was not found.' }, 404);
  const { data: before, error } = await at.db.from('teacher_checks').select('kind, done_on, note').eq('teacher_id', teacher.id);
  if (error) return reply({ error: 'The checks were not saved.' }, 500);
  const same = (b: any) => read.checks.some((c) => c.kind === b.kind && c.done_on === b.done_on && c.note === (b.note ?? ''));
  const changed = read.checks.filter((c) => !(before ?? []).some((b: any) => b.kind === c.kind && same(b)));
  const gone = (before ?? []).filter((b: any) => !read.checks.some((c) => c.kind === b.kind)).map((b: any) => b.kind);
  if (!changed.length && !gone.length) return reply({ ok: true });
  // A tick taken off goes first: if the second step fails, families are told less and never more.
  if (gone.length) { const { error: e } = await at.db.from('teacher_checks').delete().eq('teacher_id', teacher.id).in('kind', gone); if (e) return reply({ error: 'The checks were not saved.' }, 500); }
  if (changed.length) { const { error: e } = await at.db.from('teacher_checks').upsert(changed.map((c) => ({ ...c, note: c.note || null, teacher_id: teacher.id, checked_by: at.me.id, updated_at: new Date().toISOString() }))); if (e) return reply({ error: 'The checks were not saved.' }, 500); }
  await logAudit(at.db, { action: 'teacher_checks_changed', actorId: at.me.id, resourceType: 'portal_user', resourceId: teacher.id, tableName: 'teacher_checks', recordId: teacher.id, oldValues: { kinds: (before ?? []).map((b: any) => b.kind) }, newValues: { kinds: read.checks.map((c) => c.kind) } });
  return reply({ ok: true });
}
