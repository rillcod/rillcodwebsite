import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { handoverTeacherWork } from '@/lib/teachers/handover';

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

async function requireAdmin() {
  const supabase = await createServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  const { data: caller } = await adminClient()
    .from('portal_users').select('role, id').eq('id', user.id).single();
  if (!caller || caller.role !== 'admin') return null;
  return caller;
}

// GET /api/teacher-schools
// Returns schools assigned to the calling teacher (or all teacher-school rows for admin)
export async function GET(_request: NextRequest) {
  try {
    const supabase = await createServerClient();
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const admin = adminClient();
    const { data: caller } = await admin
      .from('portal_users')
      .select('role, id, school_id, school_name')
      .eq('id', user.id)
      .single();
    if (!caller) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    let rows: any[] = [];

    if (caller.role === 'teacher') {
      const { data } = await admin
        .from('teacher_schools')
        .select('id, school_id, schools ( id, name )')
        .eq('teacher_id', caller.id);
      // Build a deduplicated school list including primary school
      const seen = new Set<string>();
      const schools: any[] = [];
      // Primary school first (from portal_users)
      if (caller.school_id) {
        seen.add(caller.school_id);
        schools.push({ id: caller.school_id, name: caller.school_name || 'My School' });
      }
      for (const r of (data || [])) {
        const s = (r as any).schools;
        if (s && !seen.has(s.id)) { seen.add(s.id); schools.push({ id: s.id, name: s.name }); }
      }
      rows = schools;
    } else if (caller.role === 'admin') {
      const { data } = await admin
        .from('schools')
        .select('id, name')
        .order('name');
      rows = data || [];
    }

    return NextResponse.json({ data: rows });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}

// POST /api/teacher-schools
// Body: { teacher_id, school_id }
export async function POST(request: NextRequest) {
  try {
    const caller = await requireAdmin();
    if (!caller) return NextResponse.json({ error: 'Admin access required' }, { status: 403 });

    const { teacher_id, school_id } = await request.json();
    if (!teacher_id || !school_id) {
      return NextResponse.json({ error: 'teacher_id and school_id required' }, { status: 400 });
    }

    const { data, error } = await adminClient()
      .from('teacher_schools')
      .insert({ teacher_id, school_id, assigned_by: caller.id })
      .select()
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ data }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}

// PATCH /api/teacher-schools
// Body: { classes: [{ id, teacher_id }] }  who the main teacher of each class is from now on
export async function PATCH(request: NextRequest) {
  try {
    if (!(await requireAdmin())) return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    const body = await request.json().catch(() => ({}));
    const wanted = new Map<string, string>((Array.isArray(body.classes) ? body.classes : []).filter((c: any) => typeof c?.id === 'string' && typeof c?.teacher_id === 'string').map((c: any) => [c.id, c.teacher_id]));
    if (!wanted.size || wanted.size > 100) return NextResponse.json({ error: 'Choose the classes first.' }, { status: 400 });
    const db = adminClient();
    const [rooms, people] = await Promise.all([
      db.from('classes').select('id, name, school_id, teacher_id').in('id', [...wanted.keys()]),
      db.from('portal_users').select('id').in('id', [...new Set(wanted.values())]).eq('role', 'teacher').eq('is_active', true).not('is_deleted', 'is', true),
    ]);
    if (rooms.error || people.error) throw new Error('The classes could not be read. Please try again.');
    const able = new Set((people.data ?? []).map((p) => p.id));
    // Classes that go from one teacher to the same other teacher, in one school, move together.
    const groups = new Map<string, { from: string; to: string; school: string; ids: string[] }>();
    for (const room of rooms.data ?? []) {
      const to = wanted.get(room.id)!;
      if (!able.has(to)) return NextResponse.json({ error: `The teacher chosen for ${room.name} is switched off. Choose another one.` }, { status: 400 });
      if (room.teacher_id === to || !room.school_id) continue;
      const key = `${room.teacher_id}:${to}:${room.school_id}`;
      groups.set(key, { from: room.teacher_id ?? '', to, school: room.school_id, ids: [...(groups.get(key)?.ids ?? []), room.id] });
    }
    let moved = 0;
    for (const g of groups.values()) moved += (await handoverTeacherWork(db, { outgoingTeacherId: g.from, replacementTeacherId: g.to, classIds: g.ids, schoolIds: [g.school], scopedSchoolId: g.school, justClasses: true })).classesMoved;
    return NextResponse.json({ moved });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}

// DELETE /api/teacher-schools
// Body: { id }  (the teacher_schools row id)
export async function DELETE(request: NextRequest) {
  try {
    const caller = await requireAdmin();
    if (!caller) return NextResponse.json({ error: 'Admin access required' }, { status: 403 });

    const { id } = await request.json();
    if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

    const db = adminClient();
    const { data: place, error: missing } = await db.from('teacher_schools').select('teacher_id, school_id').eq('id', id).maybeSingle();
    if (missing) throw new Error(missing.message);
    if (!place) return NextResponse.json({ success: true });
    const { data: rooms, error: noRooms } = await db.from('classes').select('name').eq('school_id', place.school_id).eq('teacher_id', place.teacher_id).eq('status', 'active');
    if (noRooms) throw new Error(noRooms.message);
    if (rooms?.length) return NextResponse.json({ error: `This teacher still teaches ${rooms.map((r) => r.name).join(', ')}. Choose who takes ${rooms.length === 1 ? 'it' : 'them'} first.` }, { status: 409 });
    // Their home school moves with them, or they would still see the school they left.
    const { data: person, error: noPerson } = await db.from('portal_users').select('school_id').eq('id', place.teacher_id).maybeSingle();
    if (noPerson) throw new Error(noPerson.message);
    if (person?.school_id === place.school_id) {
      const { data: other } = await db.from('teacher_schools').select('school_id, schools(name)').eq('teacher_id', place.teacher_id).neq('id', id).limit(1);
      const next = other?.[0] as any;
      const { error: notMoved } = await db.from('portal_users').update({ school_id: next?.school_id ?? null, school_name: next?.schools?.name ?? null }).eq('id', place.teacher_id);
      if (notMoved) throw new Error(notMoved.message);
    }

    const { error } = await db
      .from('teacher_schools')
      .delete()
      .eq('id', id);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unexpected error' }, { status: 500 });
  }
}
