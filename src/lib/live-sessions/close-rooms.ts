import { roomNameForSession, roomServiceClient } from './livekit-server';

/**
 * Shuts the room itself. LiveKit counts minutes for every person in a room, and marking a class as finished in
 * our records never emptied it: two children who stayed on the screen kept it running for hours.
 */
export async function closeLiveRoom(sessionId: string): Promise<boolean> {
  const rooms = roomServiceClient();
  if (!rooms) return false;
  try { await rooms.deleteRoom(roomNameForSession(sessionId)); return true; }
  catch (cause) {
    // No such room is what we wanted.
    if (!/not.?found|does not exist|404/i.test(cause instanceof Error ? cause.message : String(cause))) console.error('[live room] not closed', sessionId, cause);
    return false;
  }
}

export const OVER_BY_MS = 45 * 60_000;
type Session = { status: string | null; scheduled_at: string | null; duration_minutes: number | null };

/** Should a room that still has people in it be closed now? A teacher who is teaching is never cut off. */
export function roomIsLeftOver(session: Session | null, teacherInside: boolean, now: number): boolean {
  if (!session || session.status === 'completed' || session.status === 'cancelled') return true;
  if (teacherInside) return false;
  const start = Date.parse(session.scheduled_at ?? '');
  return Number.isFinite(start) && now > start + (Number(session.duration_minutes) || 60) * 60_000 + OVER_BY_MS;
}

const OURS = /^rillcod-([0-9a-f]{8}-[0-9a-f]{3})$/;

/** Looks at every open room and closes those whose class is over. Runs with the class reminders. */
export async function closeLeftOverRooms(db: any, now = Date.now()): Promise<number> {
  const rooms = roomServiceClient();
  if (!rooms) return 0;
  let closed = 0;
  for (const room of await rooms.listRooms()) {
    const head = OURS.exec(room.name)?.[1];
    if (!head) continue;
    // The room's name holds only the first part of the class id.
    const { data, error } = await db.from('live_sessions').select('id, status, scheduled_at, duration_minutes, host_id')
      .gte('id', `${head}0-0000-0000-000000000000`).lte('id', `${head}f-ffff-ffff-ffffffffffff`).limit(2);
    if (error) { console.error('[live room] class not read', error.message); continue; }
    const session = data?.[0] ?? null;
    let teacherInside = false;
    if (session && session.status !== 'completed' && session.status !== 'cancelled') {
      const inside = (await rooms.listParticipants(room.name)).map((p) => p.identity);
      const { data: staff, error: staffError } = inside.length ? await db.from('portal_users').select('id').in('id', inside).in('role', ['admin', 'teacher']) : { data: [], error: null };
      if (staffError) continue;
      teacherInside = (staff ?? []).length > 0;
    }
    if (!roomIsLeftOver(session, teacherInside, now)) continue;
    await rooms.deleteRoom(room.name);
    closed += 1;
    console.log('[live room] closed a room whose class is over:', room.name, room.numParticipants);
  }
  return closed;
}
