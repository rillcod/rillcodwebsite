import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { getTeacherSchoolIds } from '@/lib/auth-utils';
import { canChangeGroup, groupsICanUse } from '@/lib/whatsapp/group-access';
import { groupLinkFrom } from '@/lib/whatsapp/group-link';
import { allRows } from '@/lib/supabase/fetch-all-rows';

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

async function getCaller() {
  const supabase = await createServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  const { data: profile } = await adminClient()
    .from('portal_users')
    .select('id, role, school_id, full_name, school_name')
    .eq('id', user.id)
    .single();
  if (!profile || !['admin', 'teacher', 'school'].includes(profile.role)) return null;
  return profile as typeof profile & { full_name: string | null; school_name: string | null };
}

// ── GET /api/whatsapp-groups ──────────────────────────────────────────────────
// Query params: status, group_type, school_id (admin only)
export async function GET(req: NextRequest) {
  const caller = await getCaller();
  if (!caller) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const url = new URL(req.url);
  const statusFilter    = url.searchParams.get('status') || 'active';
  const typeFilter      = url.searchParams.get('group_type') || '';
  const schoolFilter    = url.searchParams.get('school_id') || '';

  const admin = adminClient();
  let q = admin
    .from('whatsapp_groups')
    .select('*, creator:portal_users!whatsapp_groups_created_by_fkey(full_name)')
    .order('group_type')
    .order('name');

  // Status filter (all = no filter)
  if (statusFilter !== 'all') q = q.eq('status', statusFilter);
  if (typeFilter)              q = q.eq('group_type', typeFilter);

  if (caller.role === 'admin' && schoolFilter) q = q.eq('school_id', schoolFilter);
  // A school's own groups only, asked of the database itself. A teacher's are chosen below.
  if (caller.role === 'school') q = q.eq('school_id', caller.school_id ?? '00000000-0000-0000-0000-000000000000');

  const { data, error } = await allRows<any>(q.order('id'));
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Also return schools list for admin filter UI
  let schools: { id: string; name: string }[] = [];
  if (caller.role === 'admin') {
    const { data: sc } = await admin.from('schools').select('id, name').order('name');
    schools = (sc ?? []) as { id: string; name: string }[];
  }

  const visible = await groupsICanUse(admin, caller, data ?? []);
  return NextResponse.json({
    // Whoever may use a teacher's group list may also change it; a school only reads and writes messages.
    data: visible.map((group: any) => ({ ...group, can_change: caller.role === 'admin' || (caller.role === 'teacher' && (!!group.class_id || group.created_by === caller.id)) })),
    schools, caller_role: caller.role, caller_id: caller.id,
  });
}

// ── POST /api/whatsapp-groups ────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  const caller = await getCaller();
  if (!caller) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  if (caller.role === 'school') return NextResponse.json({ error: 'Only teachers and admins can create groups' }, { status: 403 });

  const body = await req.json();
  const { name, description, group_type, class_name, class_id, term, member_count, school_id } = body;

  if (!name?.trim()) return NextResponse.json({ error: 'Group name is required' }, { status: 400 });
  const link = groupLinkFrom(body.link);
  if (!link) return NextResponse.json({ error: 'That is not a WhatsApp group link. It looks like https://chat.whatsapp.com/…' }, { status: 400 });

  const admin = adminClient();

  let linkedClass: { id: string; name: string; school_id: string | null; teacher_id: string | null } | null = null;
  if (class_id) {
    const { data } = await admin.from('classes').select('id, name, school_id, teacher_id').eq('id', class_id).maybeSingle();
    linkedClass = data as { id: string; name: string; school_id: string | null; teacher_id: string | null } | null;
    if (!linkedClass) return NextResponse.json({ error: 'Selected class was not found' }, { status: 404 });
    if (caller.role === 'teacher' && linkedClass.teacher_id !== caller.id) {
      return NextResponse.json({ error: 'You can add a group only for a class you teach.' }, { status: 403 });
    }
    const { data: already } = await admin.from('whatsapp_groups').select('id').eq('class_id', linkedClass.id).eq('status', 'active').limit(1);
    if (already?.length) return NextResponse.json({ error: 'This class already has a group. Change its link instead.' }, { status: 409 });
  } else if ((group_type || 'general') === 'class') {
    return NextResponse.json({ error: 'Please choose the class.' }, { status: 400 });
  }

  // Resolve school_id and school_name
  let resolvedSchoolId: string | null = null;
  let resolvedSchoolName: string | null = null;

  if (caller.role === 'admin') {
    resolvedSchoolId = linkedClass?.school_id || school_id || null;
  } else {
    const schoolIds = await getTeacherSchoolIds(caller.id, caller.school_id ?? '');
    if (school_id) {
      if (!schoolIds.includes(school_id)) return NextResponse.json({ error: 'Not your school' }, { status: 403 });
      resolvedSchoolId = linkedClass?.school_id || school_id;
    } else {
      resolvedSchoolId = linkedClass?.school_id || caller.school_id;
    }
  }

  if (resolvedSchoolId) {
    const { data: sc } = await admin.from('schools').select('name').eq('id', resolvedSchoolId).single();
    resolvedSchoolName = (sc as any)?.name ?? null;
  }

  if (!linkedClass && group_type === 'parents' && resolvedSchoolId) {
    const { data: already } = await admin.from('whatsapp_groups').select('name').eq('school_id', resolvedSchoolId).is('class_id', null).eq('group_type', 'parents').eq('status', 'active').limit(1);
    if (already?.length) return NextResponse.json({ error: `This school already has a group for all parents: ${(already[0] as { name: string }).name}. Change its link instead.` }, { status: 409 });
  }

  const { data, error } = await admin.from('whatsapp_groups').insert({
    name: name.trim(),
    link,
    description: description?.trim() || null,
    group_type: group_type || 'general',
    class_id: linkedClass?.id ?? null,
    owner_teacher_id: linkedClass?.teacher_id ?? (caller.role === 'teacher' ? caller.id : null),
    class_name: linkedClass?.name ?? class_name?.trim() ?? null,
    term: term?.trim() || null,
    member_count: member_count ? Number(member_count) : null,
    school_id: resolvedSchoolId,
    school_name: resolvedSchoolName,
    status: 'active',
    created_by: caller.id,
  }).select('*, creator:portal_users!whatsapp_groups_created_by_fkey(full_name)').single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ data }, { status: 201 });
}

// ── PATCH /api/whatsapp-groups ───────────────────────────────────────────────
// Body: { id, ...fields }  — can update any column
export async function PATCH(req: NextRequest) {
  const caller = await getCaller();
  if (!caller) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const body = await req.json();
  const { id, ...rest } = body;
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const admin = adminClient();
  const { data: existing } = await admin.from('whatsapp_groups').select('id, created_by, school_id, class_id, group_type').eq('id', id).single();
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!(await canChangeGroup(admin, caller, existing as any))) {
    return NextResponse.json({ error: 'Only the class teacher, the person who added it or the office can change this group.' }, { status: 403 });
  }

  if ('class_id' in rest && rest.class_id) {
    const { data: targetClass } = await admin.from('classes').select('id, teacher_id').eq('id', rest.class_id).maybeSingle();
    if (!targetClass) return NextResponse.json({ error: 'Selected class was not found' }, { status: 404 });
    if (caller.role === 'teacher' && targetClass.teacher_id !== caller.id) {
      return NextResponse.json({ error: 'You can attach a group only to a class you own' }, { status: 403 });
    }
  }
  if ((rest.group_type === 'class' || (rest.group_type == null && (existing as any).group_type === 'class')) && !('class_id' in rest ? rest.class_id : (existing as any).class_id)) {
    return NextResponse.json({ error: 'Class groups require an owned class' }, { status: 400 });
  }

  // Validate link if being updated
  if ('link' in rest) {
    rest.link = groupLinkFrom(rest.link);
    if (!rest.link) return NextResponse.json({ error: 'That is not a WhatsApp group link. It looks like https://chat.whatsapp.com/…' }, { status: 400 });
  }

  // Strip unknown keys; whitelist safe columns
  const allowed = ['name','link','description','group_type','class_id','class_name','term','status','member_count','last_broadcast_at'];
  const updates: Record<string, unknown> = {};
  for (const key of allowed) {
    if (key in rest) updates[key] = rest[key] ?? null;
  }
  if (Object.keys(updates).length === 0) return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });

  const { data, error } = await admin.from('whatsapp_groups').update(updates as any).eq('id', id)
    .select('*, creator:portal_users!whatsapp_groups_created_by_fkey(full_name)').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ data });
}

// ── DELETE /api/whatsapp-groups?id=xxx ───────────────────────────────────────
export async function DELETE(req: NextRequest) {
  const caller = await getCaller();
  if (!caller) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const admin = adminClient();
  const { data: existing } = await admin.from('whatsapp_groups').select('id, created_by, school_id, class_id').eq('id', id).single();
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!(await canChangeGroup(admin, caller, existing as any))) {
    return NextResponse.json({ error: 'Only the class teacher, the person who added it or the office can remove this group.' }, { status: 403 });
  }

  const { error } = await admin.from('whatsapp_groups').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}
