import { AbortMultipartUploadCommand, CompleteMultipartUploadCommand, CreateMultipartUploadCommand, ListPartsCommand, UploadPartCommand } from '@aws-sdk/client-s3';
import { loadOfficeAutomationControls } from '@/lib/communication/automation-controls';
import { loadRules } from '@/lib/config/platform-rules';
import { goesNow } from '@/lib/communication/message-timing';
import { resolveSessionStudents } from '@/lib/live-sessions/notify';
import { deliverNotificationsOnce } from '@/lib/notifications/deliver-once';
import { sendPushNotification } from '@/lib/push';
import { getR2Client, r2Delete, R2_BUCKET } from '@/lib/r2/client';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { schoolCalendarDate } from '@/lib/timetable/sessions-from-slots';
import { keepUntil, MOST_STORED_BYTES, typeOf, whoMissed, type Ext } from './recording-rules';

/**
 * A class recording, from its first part to the day it is removed. The teacher's browser makes it and sends
 * it here in parts while the class runs, so a computer that goes off loses two minutes and not the lesson.
 */
type Rec = { id: string; session_id: string; r2_key: string | null; upload_id: string | null; started_at: string; status: string };
const FIELDS = 'id, session_id, r2_key, upload_id, started_at, status';
const at = (rec: Rec) => ({ Bucket: R2_BUCKET, Key: rec.r2_key!, UploadId: rec.upload_id! });

export class RecordingProblem extends Error {}

export async function startRecording(db: any, session: { id: string; title: string | null; school_id: string | null; program_id: string | null }, by: string, ext: Ext, now = new Date()) {
  // A teacher who reloaded the page starts a second piece; the first is closed with what had arrived.
  for (const old of await openOnes(db, session.id)) await finishRecording(db, old, now);
  const { data: sizes, error } = await allRows<any>(db.from('session_recordings').select('id, size_bytes').eq('status', 'ready').order('id'));
  if (error) throw new Error(error.message);
  const stored = (sizes ?? []).reduce((sum: number, row: any) => sum + (Number(row.size_bytes) || 0), 0);
  if (stored > MOST_STORED_BYTES) throw new RecordingProblem('There is no free space left for recordings. Delete some old ones first. The class itself goes on.');
  const { recording_keep_days: days } = await loadRules(db, 'lms.ops.online');
  const key = `live-recordings/${session.id}/${now.getTime()}.${ext}`;
  const made = await getR2Client().send(new CreateMultipartUploadCommand({ Bucket: R2_BUCKET, Key: key, ContentType: typeOf(key) }));
  if (!made.UploadId) throw new Error('The storage gave no upload number.');
  const { data, error: saveError } = await db.from('session_recordings').insert({
    session_id: session.id, school_id: session.school_id, program_id: session.program_id, title: session.title, r2_key: key, upload_id: made.UploadId,
    status: 'recording', started_by: by, started_at: now.toISOString(), keep_until: keepUntil(schoolCalendarDate(now), days),
  }).select('id').single();
  if (saveError) {
    await getR2Client().send(new AbortMultipartUploadCommand({ Bucket: R2_BUCKET, Key: key, UploadId: made.UploadId })).catch(() => {});
    throw new Error(saveError.message);
  }
  return data.id as string;
}

export async function findRecording(db: any, sessionId: string, id: string): Promise<Rec | null> {
  const { data, error } = await db.from('session_recordings').select(FIELDS).eq('id', id).eq('session_id', sessionId).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function savePart(db: any, rec: Rec, part: number, body: Uint8Array, now = new Date()) {
  if (rec.status !== 'recording' || !rec.upload_id) throw new RecordingProblem('This recording is already closed.');
  await getR2Client().send(new UploadPartCommand({ ...at(rec), PartNumber: part, Body: body, ContentLength: body.byteLength }));
  // closeForgotten reads this to know that the teacher is still there.
  await db.from('session_recordings').update({ updated_at: now.toISOString() }).eq('id', rec.id).eq('status', 'recording');
}

async function openOnes(db: any, sessionId?: string): Promise<Rec[]> {
  let query = db.from('session_recordings').select(FIELDS).eq('status', 'recording').not('upload_id', 'is', null);
  if (sessionId) query = query.eq('session_id', sessionId);
  const { data, error } = await query.order('started_at').limit(100);
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** Joins the parts that arrived. Nothing arrived means there is nothing to keep, so the row goes too. */
export async function finishRecording(db: any, rec: Rec, now = new Date(), seconds?: number): Promise<'ready' | 'empty' | 'already'> {
  // Whoever changes the row first does the work: a teacher pressing Stop, or the sweep.
  const { data: mine, error } = await db.from('session_recordings').update({ status: 'processing', updated_at: now.toISOString() }).eq('id', rec.id).eq('status', 'recording').select('id');
  if (error) throw new Error(error.message);
  if (!mine?.length) return 'already';
  try {
    const parts: Array<{ PartNumber: number; ETag: string; size: number; at: number }> = [];
    let marker: string | undefined;
    do {
      const page = await getR2Client().send(new ListPartsCommand({ ...at(rec), PartNumberMarker: marker }));
      for (const p of page.Parts ?? []) if (p.PartNumber && p.ETag) parts.push({ PartNumber: p.PartNumber, ETag: p.ETag, size: p.Size ?? 0, at: p.LastModified?.getTime() ?? 0 });
      marker = page.IsTruncated ? String(page.NextPartNumberMarker ?? '') || undefined : undefined;
    } while (marker);
    if (!parts.length) {
      await getR2Client().send(new AbortMultipartUploadCommand(at(rec))).catch(() => {});
      await db.from('session_recordings').delete().eq('id', rec.id);
      return 'empty';
    }
    parts.sort((a, b) => a.PartNumber - b.PartNumber);
    await getR2Client().send(new CompleteMultipartUploadCommand({ ...at(rec), MultipartUpload: { Parts: parts.map(({ PartNumber, ETag }) => ({ PartNumber, ETag })) } }));
    // Without the teacher's own count, the last part to arrive says how long it ran.
    const ran = seconds ?? Math.round((Math.max(...parts.map((p) => p.at)) - Date.parse(rec.started_at)) / 1000);
    const { error: saveError } = await db.from('session_recordings').update({
      status: 'ready', upload_id: null, error: null, ended_at: now.toISOString(), updated_at: now.toISOString(),
      size_bytes: parts.reduce((sum, p) => sum + p.size, 0), duration_seconds: ran > 0 ? ran : null,
    }).eq('id', rec.id);
    if (saveError) throw new Error(saveError.message);
    return 'ready';
  } catch (cause) {
    // Left open, so the next sweep tries again with the same parts.
    await db.from('session_recordings').update({ status: 'recording', error: String(cause instanceof Error ? cause.message : cause).slice(0, 300) }).eq('id', rec.id);
    throw cause;
  }
}

const QUIET_MS = 15 * 60_000;
/** A teacher who closed the computer never pressed Stop. Parts come about every two minutes, so 15 quiet minutes means it is over. */
export async function closeForgotten(db: any, now = new Date()): Promise<number> {
  let closed = 0;
  for (const rec of await openOnes(db)) {
    const { data: row } = await db.from('session_recordings').select('updated_at').eq('id', rec.id).maybeSingle();
    if (now.getTime() - Date.parse(row?.updated_at ?? rec.started_at) < QUIET_MS) continue;
    try { if (await finishRecording(db, rec, now) === 'ready') closed += 1; } catch (cause) { console.error('[recordings] could not close', rec.id, cause); }
  }
  return closed;
}

/** Each learner who missed a recorded class, and their parent, is told once where to watch it. */
export async function tellWhoMissed(db: any, now = new Date()): Promise<number> {
  const controls = await loadOfficeAutomationControls(db);
  if (!controls.automatic_messages_enabled || !controls.missed_class_enabled) return 0;
  if (!(await goesNow(db, 'missed_class', controls.timings.missed_class, now))) return 0;
  const { data: ready, error } = await db.from('session_recordings')
    .select('id, session_id, live_sessions(id, title, status, program_id, school_id, notes)')
    .eq('status', 'ready').is('absent_told_at', null).not('keep_until', 'is', null).order('started_at').limit(40);
  if (error) throw new Error(error.message);
  let told = 0;
  for (const rec of ready ?? []) {
    const session = Array.isArray(rec.live_sessions) ? rec.live_sessions[0] : rec.live_sessions;
    // While the class is still on, a child may yet come in.
    if (!session || session.status === 'live') continue;
    const expected = await resolveSessionStudents(session);
    const { data: came, error: cameError } = await db.from('live_session_attendance').select('portal_user_id').eq('session_id', rec.session_id);
    if (cameError) throw new Error(cameError.message);
    const missed = whoMissed(expected, new Set((came ?? []).map((row: any) => row.portal_user_id)));
    if (missed.length) {
      const names = new Map(missed.map((m) => [m.id, (m.full_name || '').trim().split(/\s+/)[0] || 'Your child']));
      const { data: children } = await db.from('students').select('id, user_id').in('user_id', missed.map((m) => m.id));
      const childOf = new Map((children ?? []).map((c: any) => [c.id, c.user_id]));
      const { data: links } = childOf.size ? await db.from('parent_student_links').select('parent_id, student_id').in('student_id', [...childOf.keys()]) : { data: [] };
      const words = `"${session.title}"`;
      const rows = [
        ...missed.map((m) => ({ user_id: m.id, title: 'You can watch the class you missed', message: `${words} was recorded. Watch it when you are free.`, type: 'info', is_read: false, action_url: '/dashboard/learning' })),
        ...(links ?? []).filter((l: any) => l.parent_id).map((l: any) => ({ user_id: l.parent_id, title: 'A class your child missed', message: `${names.get(childOf.get(l.student_id) as string) ?? 'Your child'} was not in ${words}. The teacher’s screen and voice were recorded, so they can watch it.`, type: 'info', is_read: false, action_url: '/dashboard/my-children' })),
      ];
      // One class can have two recordings when the teacher reloaded the page, and two children can share a parent: one note each.
      const sent = await deliverNotificationsOnce(db, [...new Map(rows.map((r) => [r.user_id, r])).values()], { sourceType: 'missed_class', sourceId: rec.session_id });
      if (sent.error) throw new Error(sent.error);
      told += sent.created;
      for (const id of sent.createdUserIds) {
        const row = rows.find((r) => r.user_id === id)!;
        await sendPushNotification(id, { title: row.title, body: row.message, url: row.action_url }).catch(() => {});
      }
    }
    await db.from('session_recordings').update({ absent_told_at: now.toISOString() }).eq('id', rec.id);
  }
  return told;
}

/** Recordings past their last day. Only those made with a last day on them: families were told how long each one stays. */
export async function removeOldRecordings(db: any, now = new Date()): Promise<number> {
  const { data, error } = await db.from('session_recordings').select('id, r2_key').eq('status', 'ready').lt('keep_until', schoolCalendarDate(now)).limit(100);
  if (error) throw new Error(error.message);
  let gone = 0;
  for (const row of data ?? []) {
    try {
      if (row.r2_key) await r2Delete(row.r2_key);
      const { error: rowError } = await db.from('session_recordings').delete().eq('id', row.id);
      if (!rowError) gone += 1;
    } catch (cause) { console.error('[recordings] could not remove', row.id, cause); }
  }
  return gone;
}
