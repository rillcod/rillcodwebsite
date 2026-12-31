import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { teacherCanManageProject } from '@/lib/lab/manage';
import { siteKey } from '@/lib/lab/site';

// GET /api/lab/projects/[id] — one piece of work: my own, or my learner's
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await context.params;
  const admin = createAdminClient() as any;
  const [{ data: profile }, { data: work }] = await Promise.all([
    admin.from('portal_users').select('role').eq('id', user.id).maybeSingle(),
    admin.from('lab_projects').select('*, portal_users!lab_projects_user_id_fkey(full_name)').eq('id', id).maybeSingle(),
  ]);
  const gone = NextResponse.json({ error: 'This work is not here any more.' }, { status: 404 });
  if (!work) return gone;
  const mine = work.user_id === user.id;
  if (!mine && profile?.role !== 'admin' && !(profile?.role === 'teacher' && await teacherCanManageProject(user.id, id))) return gone;
  const { portal_users: who, ...row } = work;
  return NextResponse.json({ data: { ...row, learner: mine ? null : who?.full_name ?? 'Learner' } });
}

/** A teacher's own work is theirs, beside the work of their learners. */
async function teacherMay(teacherId: string, projectId: string) {
  const { data } = await (createAdminClient() as any).from('lab_projects').select('user_id').eq('id', projectId).maybeSingle();
  return data?.user_id === teacherId || teacherCanManageProject(teacherId, projectId);
}

// PATCH /api/lab/projects/[id] — update project
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = await createServerClient();
  const { data: { user }, error: authErr } = await supabase.auth.getUser();
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const body = await request.json();
  const { title, code, blocks_xml, is_public, lesson_id, assignment_id } = body;

  const update: any = {};
  if (title) update.title = title;
  if (typeof code === 'string') {
    if (code.length > 500_000) return NextResponse.json({ error: 'This work is too big to save. Take out very long lines or pictures.' }, { status: 413 });
    update.code = code;
  }
  if (blocks_xml !== undefined) update.blocks_xml = blocks_xml || null;
  if (is_public !== undefined) update.is_public = is_public;
  if (lesson_id) update.lesson_id = lesson_id;
  if (assignment_id) update.assignment_id = assignment_id;
  update.updated_at = new Date().toISOString();

  const { data: profile } = await supabase
    .from('portal_users')
    .select('id, role, school_id')
    .eq('id', user.id)
    .single();

  const isStaff = ['admin', 'teacher'].includes(profile?.role || '');
  if (profile?.role === 'teacher') {
    const allowed = await teacherMay(profile.id, id);
    if (!allowed) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  let query = (supabase as any)
    .from('lab_projects')
    .update(update)
    .eq('id', id);
  
  if (!isStaff) {
    query = query.eq('user_id', user.id);
  }

  const { data, error } = await query.select().single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ data });
}

// DELETE /api/lab/projects/[id] — delete project
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = await createServerClient();
  const { data: { user }, error: authErr } = await supabase.auth.getUser();
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;

  const { data: profile } = await supabase
    .from('portal_users')
    .select('id, role, school_id')
    .eq('id', user.id)
    .single();

  const isStaff = ['admin', 'teacher'].includes(profile?.role || '');
  if (profile?.role === 'teacher') {
    const allowed = await teacherMay(profile.id, id);
    if (!allowed) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  let query = (supabase as any)
    .from('lab_projects')
    .delete()
    .eq('id', id);

  if (!isStaff) {
    query = query.eq('user_id', user.id);
  }

  const { data: gone, error } = await query.select('id');

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // A deleted page must not stay online.
  if (gone?.length) await (createAdminClient() as any).from('showcase_items').update({ is_published: false }).eq('file_url', siteKey(id));
  return NextResponse.json({ success: true });
}
