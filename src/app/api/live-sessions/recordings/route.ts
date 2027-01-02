import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient as adminClient } from '@/lib/supabase/admin';
import {
  requireLiveSessionUser as requireAuth,
  canAccessLiveSession,
  getStudentProgramIds,
  getStudentSchoolIds,
  type LiveSessionCaller,
} from '@/lib/live-sessions/authz';
import { r2SignedUrl } from '@/lib/r2/client';
import { parseLiveTeachingLink } from '@/lib/live-sessions/teaching-link';
import { keptItems } from '@/lib/live-sessions/keep-in-library';
import { getParentLinkScope } from '@/lib/parents/links';

export const dynamic = 'force-dynamic';

// GET /api/live-sessions/recordings
// The student "Class Replays" library — every finished recording the caller may watch,
// scoped exactly like the live-sessions list (school broadcast / their school / their
// programmes). Each returns a short-lived signed R2 URL. Part of the learning path.
export async function GET(req: NextRequest) {
  const caller = await requireAuth();
  if (!caller) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // Optional filters — a lesson-resources view passes ?lessonId=…, a session view ?sessionId=…
  const { searchParams } = new URL(req.url);
  const lessonId = searchParams.get('lessonId');
  const sessionIdParam = searchParams.get('sessionId');

  const admin = adminClient();

  // A parent sees what each of their own children may see, and nothing else.
  type Learner = LiveSessionCaller & { full_name?: string | null };
  let learners: Learner[] = caller.role === 'student' ? [caller as Learner] : [];
  if (caller.role === 'parent') {
    const { data: me } = await admin.from('portal_users').select('id, email').eq('id', caller.id).maybeSingle();
    const scope = me ? await getParentLinkScope(admin as any, me) : null;
    if (!scope?.studentUserIds.length) return NextResponse.json({ recordings: [] });
    const { data: children, error } = await admin.from('portal_users').select('id, role, school_id, full_name').in('id', scope.studentUserIds).eq('role', 'student').eq('is_active', true).not('is_deleted', 'is', true);
    if (error) return NextResponse.json({ error: 'The recorded lessons could not be read just now.' }, { status: 500 });
    learners = (children ?? []) as unknown as Learner[];
    if (!learners.length) return NextResponse.json({ recordings: [] });
  }
  const family = caller.role === 'student' || caller.role === 'parent';
  let query = admin
    .from('session_recordings')
    .select('id, session_id, lesson_id, title, status, duration_seconds, size_bytes, r2_key, started_at, ended_at, keep_until, school_id, program_id, live_sessions(id, title, class_id, notes, scheduled_at, host_id, school_id, program_id, program:programs(name))')
    .order('started_at', { ascending: false })
    .limit(200);
  // Students only see finished replays; staff also see in-flight ones ('processing'/'recording')
  // so a host isn't left wondering where a just-stopped recording went.
  query = family
    ? query.eq('status', 'ready')
    : query.in('status', ['ready', 'processing', 'recording']);
  if (lessonId) query = query.eq('lesson_id', lessonId);
  if (sessionIdParam) query = query.eq('session_id', sessionIdParam);

  // Candidate scoping (widen the set; canAccessLiveSession still gates each row below).
  if (family) {
    const filters = ['school_id.is.null'];
    const schoolIds = [...new Set((await Promise.all(learners.map((l) => getStudentSchoolIds(admin as any, l.id, l.school_id)))).flat())];
    if (schoolIds.length) filters.push(`school_id.in.(${schoolIds.join(',')})`);
    const programIds = [...new Set((await Promise.all(learners.map((l) => getStudentProgramIds(admin as any, l.id)))).flat())];
    if (programIds.length > 0) filters.push(`program_id.in.(${programIds.join(',')})`);
    query = query.or(filters.join(','));
  } else if (caller.role === 'school') {
    if (!caller.school_id) return NextResponse.json({ recordings: [] });
    query = query.eq('school_id', caller.school_id);
  } else if (caller.role === 'teacher') {
    // LMS isolation: a teacher sees ONLY recordings of the live sessions they host —
    // never another teacher's, even within the same school.
    const { data: mySessions } = await admin.from('live_sessions').select('id').eq('host_id', caller.id);
    const ids = (mySessions ?? []).map((s: any) => s.id);
    if (ids.length === 0) return NextResponse.json({ recordings: [] });
    query = query.in('session_id', ids);
  } // admin: no filter

  const { data, error } = (await query) as { data: any[] | null; error: { message: string } | null };
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Who was in each lesson, so a family is told which ones were missed.
  const came = new Set<string>();
  if (family && data?.length) {
    const { data: inside } = await admin.from('live_session_attendance').select('session_id, portal_user_id').in('session_id', [...new Set(data.map((r: any) => r.session_id).filter(Boolean))]).in('portal_user_id', learners.map((l) => l.id));
    for (const row of (inside ?? []) as any[]) came.add(`${row.session_id}|${row.portal_user_id}`);
  }

  const mayKeep = caller.role === 'admin' || caller.role === 'teacher';
  const kept = mayKeep ? await keptItems(admin, (data ?? []).map((r: any) => r.id)).catch((e) => { console.error('[recordings] library', e); return new Map<string, string>(); }) : new Map<string, string>();
  const out = [];
  for (const rec of data ?? []) {
    const session = (rec as any).live_sessions;
    // Belt-and-suspenders: verify per-session access (never over-serve on the OR filter).
    // A lesson made from a class plan names its class in the notes, so it belongs to that class alone.
    const where = session && { ...session, class_id: session.class_id ?? parseLiveTeachingLink(session.notes)?.classId ?? null };
    const may: Learner[] = [];
    if (family) { for (const l of learners) if (where && (await canAccessLiveSession(admin as any, l, where))) may.push(l); if (!may.length) continue; }
    else if (caller.role !== 'admin' && where && !(await canAccessLiveSession(admin as any, caller, where))) continue;
    // A teacher/admin manages recordings of sessions they can manage (host-scoped here).
    const canManage = caller.role === 'admin' || (session?.host_id && session.host_id === caller.id) || false;
    out.push({
      id: rec.id,
      session_id: rec.session_id,
      lesson_id: (rec as any).lesson_id ?? null,
      program_id: rec.program_id ?? session?.program_id ?? null,
      status: rec.status,
      title: rec.title || session?.title || 'Class Recording',
      program_name: session?.program?.name ?? null,
      session_date: session?.scheduled_at ?? rec.started_at,
      duration_seconds: rec.duration_seconds,
      size_bytes: rec.size_bytes,
      started_at: rec.started_at,
      can_manage: !!canManage,
      can_keep: !!canManage && mayKeep && rec.status === 'ready',
      library_item: kept.get(rec.id) ?? null,
      keep_until: (rec as any).keep_until ?? null,
      missed: family && may.some((l) => !came.has(`${rec.session_id}|${l.id}`)),
      children: caller.role === 'parent' ? may.map((l) => String(l.full_name ?? '').split(' ')[0]).filter(Boolean) : [],
      playback_url: rec.status === 'ready' && rec.r2_key ? await r2SignedUrl(rec.r2_key, 6 * 3600) : null,
    });
  }

  return NextResponse.json({ recordings: out });
}
