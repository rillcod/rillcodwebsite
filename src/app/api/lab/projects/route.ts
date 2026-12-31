import { allRows } from '@/lib/supabase/fetch-all-rows';
import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

const CODE_LIMIT = 500_000;

async function allowedStudentIdsForStaff(profile: any, targetUserId?: string | null) {
  if (profile?.role === 'admin') return targetUserId ? [targetUserId] : null;
  if (profile?.role !== 'teacher') return [];
  const admin = createAdminClient();
  const { data: classes } = await admin
    .from('classes')
    .select('id')
    .eq('teacher_id', profile.id);
  const classIds = (classes ?? []).map((row: any) => row.id).filter(Boolean);

  let q = admin
    .from('portal_users')
    .select('id')
    .eq('role', 'student');

  const scopeParts = [`primary_teacher_id.eq.${profile.id}`];
  if (classIds.length > 0) scopeParts.push(`class_id.in.(${classIds.join(',')})`);
  q = q.or(scopeParts.join(',')) as typeof q;

  if (targetUserId) q = q.eq('id', targetUserId);
  const { data } = await allRows(q);
  return (data ?? []).map((row: any) => row.id);
}

// GET /api/lab/projects — my own work. ?userId= is one learner's work, for their teacher.
// Teachers see everything their learners made on the Projects page.
export async function GET(request: NextRequest) {
  const supabase = await createServerClient();
  const { data: { user }, error: authErr } = await supabase.auth.getUser();
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const targetUserId = searchParams.get('userId');

  const { data: profile } = await supabase
    .from('portal_users')
    .select('id, role, school_id')
    .eq('id', user.id)
    .single();

  const isStaff = ['admin', 'teacher'].includes(profile?.role || '');

  let query = (supabase as any).from('lab_projects').select('*');

  if (targetUserId && isStaff) {
    if (profile?.role === 'teacher') {
      const allowedIds = await allowedStudentIdsForStaff(profile, targetUserId);
      if (!Array.isArray(allowedIds) || !allowedIds.includes(targetUserId)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    query = query.eq('user_id', targetUserId);
  } else {
    query = query.eq('user_id', user.id);
  }

  const { data, error } = await query.order('updated_at', { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ data });
}

// POST /api/lab/projects — create project
export async function POST(request: NextRequest) {
  const supabase = await createServerClient();
  const { data: { user }, error: authErr } = await supabase.auth.getUser();
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json();
  const { title, language, code, blocks_xml, lesson_id, assignment_id } = body;
  if (typeof code === 'string' && code.length > CODE_LIMIT) return NextResponse.json({ error: 'This work is too big to save. Take out very long lines or pictures.' }, { status: 413 });

    const { data: profile } = await supabase
      .from('portal_users')
      .select('id, role, school_id')
      .eq('id', user.id)
      .single();
  
    const isStaff = ['admin', 'teacher'].includes(profile?.role || '');
    const userIdToSave = (isStaff && body.student_id) ? body.student_id : user.id;
    if (profile?.role === 'teacher' && userIdToSave !== user.id) {
      const allowedIds = await allowedStudentIdsForStaff(profile, userIdToSave);
      if (!Array.isArray(allowedIds) || !allowedIds.includes(userIdToSave)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { data, error } = await (supabase as any)
    .from('lab_projects')
    .insert({
      user_id: userIdToSave,
      title: title || 'Untitled Project',
      language,
      code,
      blocks_xml,
      lesson_id,
      assignment_id,
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ data });
}
