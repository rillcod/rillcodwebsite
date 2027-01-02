import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireLiveSessionUser, canManageLiveSession } from '@/lib/live-sessions/authz';
import { loadRules } from '@/lib/config/platform-rules';
import { reconcilePendingRecordings, startBackupRecording, egressClient } from '@/lib/live-sessions/livekit-server';
import { MOST_PART_BYTES, MOST_PARTS, keepUntil } from '@/lib/live-sessions/recording-rules';
import { findRecording, finishRecording, RecordingProblem, savePart, startRecording } from '@/lib/live-sessions/recording-store';
import { schoolCalendarDate } from '@/lib/timetable/sessions-from-slots';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };
const say = (error: string, status: number) => NextResponse.json({ error }, { status });

/** The backup recorder belongs to LiveKit, so its own words are turned into something a teacher can use. */
function friendly(raw: string | undefined) {
  const msg = raw ?? '';
  if (/start signal not received|no.*egress.*(worker|available)|not enabled/i.test(msg)) return 'The backup recorder did not answer. The class goes on without a recording.';
  if (/quota|limit|credit|billing/i.test(msg)) return 'The backup recorder has no free minutes left this month. The class goes on without a recording.';
  return 'The backup recorder stopped. The class goes on.';
}

async function open(id: string) {
  const caller = await requireLiveSessionUser();
  if (!caller) return { error: 'Please sign in again.', status: 401 };
  const admin = createAdminClient();
  const { data: session } = await admin.from('live_sessions').select('id, host_id, school_id, program_id, title, status').eq('id', id).maybeSingle();
  if (!session) return { error: 'This class was not found.', status: 404 };
  if (!(await canManageLiveSession(admin as any, caller, session))) return { error: 'Only the teacher can record this class.', status: 403 };
  return { admin: admin as any, caller, session };
}

/** GET: is it being recorded, by which recorder, and should it start by itself? */
export async function GET(_req: NextRequest, context: Ctx) {
  const { id } = await context.params;
  const ctx = await open(id);
  if ('error' in ctx) return say(ctx.error!, ctx.status!);
  await reconcilePendingRecordings(ctx.admin, id);
  const { data: rows } = await ctx.admin.from('session_recordings').select('id, status, egress_id, error').eq('session_id', id).order('started_at', { ascending: false }).limit(5);
  const active = (rows ?? []).find((r: any) => r.status === 'recording') ?? null;
  const rules = await loadRules(ctx.admin, 'lms.ops.online').catch(() => null);
  return NextResponse.json({
    recording: !!active, backup: !!active?.egress_id,
    // Only for the teacher whose class it is, or two people in the room would both record.
    auto: !!rules?.record_classes && ctx.session.host_id === ctx.caller.id && ctx.session.status !== 'completed',
    lastError: !active && rows?.[0]?.status === 'failed' && rows[0].egress_id ? friendly(rows[0].error) : null,
  });
}

/** POST { action: 'start', ext } or { action: 'start', backup: true } or { action: 'stop', recordingId?, seconds? } */
export async function POST(req: NextRequest, context: Ctx) {
  const { id } = await context.params;
  const ctx = await open(id);
  if ('error' in ctx) return say(ctx.error!, ctx.status!);
  const { admin, caller, session } = ctx;
  const body = await req.json().catch(() => ({} as Record<string, unknown>));
  try {
    if (body.action === 'start' && body.backup === true) {
      const { data: on } = await admin.from('session_recordings').select('id').eq('session_id', id).eq('status', 'recording').limit(1);
      if (on?.length) return NextResponse.json({ recordingId: on[0].id, backup: true });
      const made = await startBackupRecording(id, caller.id);
      if ('problem' in made) return say(made.problem, 400);
      const { recording_keep_days: days } = await loadRules(admin, 'lms.ops.online');
      const { data, error } = await admin.from('session_recordings').insert({
        session_id: id, school_id: session.school_id, program_id: session.program_id, title: session.title, egress_id: made.egressId, r2_key: made.key,
        status: 'recording', started_by: caller.id, keep_until: keepUntil(schoolCalendarDate(), days),
      }).select('id').single();
      if (error) throw new Error(error.message);
      return NextResponse.json({ recordingId: data.id, backup: true });
    }
    if (body.action === 'start') return NextResponse.json({ recordingId: await startRecording(admin, session as any, caller.id, body.ext === 'webm' ? 'webm' : 'mp4') });
    if (body.action === 'stop') {
      const seconds = Number.isFinite(Number(body.seconds)) && Number(body.seconds) > 0 ? Math.min(43_200, Math.round(Number(body.seconds))) : undefined;
      const { data: rows } = await admin.from('session_recordings').select('id, egress_id').eq('session_id', id).eq('status', 'recording').order('started_at', { ascending: false }).limit(5);
      const wanted = typeof body.recordingId === 'string' ? (rows ?? []).filter((r: any) => r.id === body.recordingId) : rows ?? [];
      for (const row of wanted) {
        if (row.egress_id) {
          await egressClient()?.stopEgress(row.egress_id).catch(() => { /* it had ended already; LiveKit tells us */ });
          await admin.from('session_recordings').update({ status: 'processing', ended_at: new Date().toISOString() }).eq('id', row.id);
        } else { const rec = await findRecording(admin, id, row.id); if (rec) await finishRecording(admin, rec, new Date(), seconds); }
      }
      return NextResponse.json({ ok: true });
    }
    return say('Unknown action', 400);
  } catch (cause) {
    if (cause instanceof RecordingProblem) return say(cause.message, 400);
    console.error('[recording]', cause);
    return say(body.backup ? friendly(cause instanceof Error ? cause.message : '') : 'The recording did not work this time. The class goes on.', 502);
  }
}

/** PUT ?recording=&part= with the bytes of one part, sent by the teacher's browser while the class runs. */
export async function PUT(req: NextRequest, context: Ctx) {
  const { id } = await context.params;
  const part = Number(req.nextUrl.searchParams.get('part')), recordingId = req.nextUrl.searchParams.get('recording') ?? '';
  if (!Number.isInteger(part) || part < 1 || part > MOST_PARTS || !/^[0-9a-f-]{36}$/i.test(recordingId)) return say('This part is not right.', 400);
  if (Number(req.headers.get('content-length') ?? 0) > MOST_PART_BYTES) return say('This part is too large.', 413);
  const ctx = await open(id);
  if ('error' in ctx) return say(ctx.error!, ctx.status!);
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > MOST_PART_BYTES) return say('This part is not right.', 400);
  try {
    const rec = await findRecording(ctx.admin, id, recordingId);
    if (!rec) return say('This recording was not found.', 404);
    await savePart(ctx.admin, rec, part, bytes);
    return NextResponse.json({ ok: true });
  } catch (cause) {
    if (cause instanceof RecordingProblem) return say(cause.message, 409);
    console.error('[recording part]', cause);
    return say('This part was not saved.', 502);
  }
}
