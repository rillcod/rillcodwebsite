import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { r2Delete, r2ListFolder } from '@/lib/r2/client';
import { logAudit } from '@/lib/audit/log';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

function adminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

// A wipe cannot be undone, so only a platform admin may look at it or do it.
async function requireAdmin() {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Please sign in again.', status: 401 as const };
  const admin = adminClient();
  const { data: caller } = await admin.from('portal_users').select('id, role, is_active').eq('id', user.id).maybeSingle();
  if (!caller || caller.role !== 'admin' || caller.is_active === false) return { error: 'Only the office admin can wipe a school.', status: 403 as const };
  return { admin, caller };
}

function refused(error: { message: string }) {
  if (error.message.includes('SCHOOL_NOT_CLOSED')) {
    return NextResponse.json({ error: 'Close this school first. Only a closed school can be wiped.' }, { status: 409 });
  }
  console.error('[schools/wipe]', error.message);
  return NextResponse.json({ error: 'The school could not be wiped. Nothing was deleted. Please try again.' }, { status: 500 });
}

/** What would go, found by doing the whole wipe and undoing it. `?copy=1` gives every record as a file to keep. */
export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const ctx = await requireAdmin();
  if ('error' in ctx) return NextResponse.json({ error: ctx.error }, { status: ctx.status });
  const copy = req.nextUrl.searchParams.get('copy') === '1';

  const { data, error } = await (ctx.admin as any).rpc('wipe_school', { p_school: id, p_really: false, p_copy: copy });
  if (error) return refused(error);
  if (!copy) return NextResponse.json({ school: data.school, counts: data.counts, money: data.money });

  const name = String(data.school).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'school';
  return new NextResponse(JSON.stringify(data), {
    headers: { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="${name}-copy.json"`, 'Cache-Control': 'no-store' },
  });
}

/** Body: { confirmName } must be the school's name. */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const ctx = await requireAdmin();
  if ('error' in ctx) return NextResponse.json({ error: ctx.error }, { status: ctx.status });
  const { admin, caller } = ctx;

  const { data: school } = await admin.from('schools').select('id, name').eq('id', id).maybeSingle();
  if (!school) return NextResponse.json({ error: 'This school was not found. It may already be gone.' }, { status: 404 });

  const body = await req.json().catch(() => ({} as Record<string, unknown>));
  const confirmName = typeof body.confirmName === 'string' ? body.confirmName.trim() : '';
  if (!confirmName || confirmName.toLowerCase() !== String(school.name ?? '').trim().toLowerCase()) {
    return NextResponse.json({ error: 'The name you typed is not the same as the school’s name.' }, { status: 400 });
  }

  // The files are listed first, while the records still say where they are, and deleted last:
  // if the records cannot be wiped, no file is lost.
  const [recordings, files] = await Promise.all([
    admin.from('session_recordings').select('r2_key').eq('school_id', id),
    admin.from('files').select('storage_path').eq('school_id', id),
  ]);
  if (recordings.error || files.error) return refused((recordings.error ?? files.error)!);

  const { data, error } = await (admin as any).rpc('wipe_school', { p_school: id, p_really: true, p_copy: false });
  if (error) return refused(error);

  const keys = new Set<string>([
    ...(recordings.data ?? []).map((row: any) => row.r2_key),
    ...(files.data ?? []).map((row: any) => row.storage_path),
    ...(await r2ListFolder(`${id}/`).catch(() => [])),
  ].filter(Boolean));
  let filesLeft = 0;
  for (const key of keys) await r2Delete(key).catch(() => { filesLeft += 1; });

  // Says that a wipe was done and by whom. The school itself is not named: it is gone.
  await logAudit(admin as any, {
    action: 'delete_school', actorId: caller.id, resourceType: 'school', newValue: 'Wiped a closed school',
    newValues: { summary: 'Wiped a closed school', counts: data.counts, files_deleted: keys.size - filesLeft, files_left: filesLeft },
  });

  return NextResponse.json({ success: true, school: school.name, counts: data.counts, filesLeft });
}
