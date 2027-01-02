import {
  RoomServiceClient,
  EgressClient,
  EncodedFileOutput,
  EncodedFileType,
  EgressStatus,
  S3Upload,
  TrackSource,
} from 'livekit-server-sdk';

// Central LiveKit server config — one place so token issuing, moderation (mute/kick) and
// recording (Egress) all agree on the room name and credentials.

export function livekitEnv() {
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const url = process.env.LIVEKIT_URL;
  if (!apiKey || !apiSecret || !url) return null;
  return { apiKey, apiSecret, url };
}

/** HTTP(S) base for the server SDK (LiveKit REST). Accepts ws(s)://, http(s)://, or bare host. */
function httpUrl(url: string) {
  const trimmed = url.trim().replace(/\/+$/, '');
  if (/^wss:/i.test(trimmed)) return trimmed.replace(/^wss:/i, 'https:');
  if (/^ws:/i.test(trimmed)) return trimmed.replace(/^ws:/i, 'http:');
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

// The SAME formula the token route uses — every participant, the moderator and Egress must
// target the identical room, so keep this the single source of truth.
export function roomNameForSession(sessionId: string) {
  return `rillcod-${sessionId.slice(0, 12)}`;
}

export function roomServiceClient() {
  const env = livekitEnv();
  if (!env) return null;
  return new RoomServiceClient(httpUrl(env.url), env.apiKey, env.apiSecret);
}

/**
 * Make sure the LiveKit room exists before anyone tries to join.
 * Without this, only the host (roomCreate grant) could open the room — students
 * who joined first (or while the host was stuck reconnecting) got rejected.
 */
export async function ensureLiveKitRoom(sessionId: string): Promise<void> {
  const rs = roomServiceClient();
  if (!rs) return;
  const name = roomNameForSession(sessionId);
  try {
    await rs.createRoom({
      name,
      // Keep an empty room around so late joiners still have somewhere to land.
      emptyTimeout: 60 * 60,
      maxParticipants: 120,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    // Already exists is success. Anything else is best-effort — token still has roomCreate.
    if (!/already exists|conflict|409/i.test(msg)) {
      console.warn('[livekit] ensureLiveKitRoom', name, msg);
    }
  }
}

/**
 * Drop a zombie participant with the same identity so a fresh join isn't rejected
 * as DUPLICATE_IDENTITY after a reconnect loop left a ghost connection.
 */
export async function clearStaleLiveKitParticipant(
  sessionId: string,
  identity: string,
): Promise<void> {
  const rs = roomServiceClient();
  if (!rs || !identity) return;
  try {
    await rs.removeParticipant(roomNameForSession(sessionId), identity);
  } catch {
    /* not present — fine */
  }
}

export function egressClient() {
  const env = livekitEnv();
  if (!env) return null;
  return new EgressClient(httpUrl(env.url), env.apiKey, env.apiSecret);
}

/**
 * The backup recorder, for a teacher whose browser cannot use ours. It uses LiveKit's recording minutes.
 * It takes this one person's shared screen and microphone by name, so no child's camera or voice is in it.
 */
export async function startBackupRecording(sessionId: string, teacherId: string): Promise<{ egressId: string; key: string } | { problem: string }> {
  const eg = egressClient(), rooms = roomServiceClient();
  if (!eg || !rooms || !process.env.R2_ENDPOINT || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY) return { problem: 'This browser cannot record, and there is no backup recorder. The class goes on.' };
  const room = roomNameForSession(sessionId);
  const { tracks } = await rooms.getParticipant(room, teacherId);
  const sid = (source: TrackSource) => tracks.find((t) => t.source === source)?.sid;
  const video = sid(TrackSource.SCREEN_SHARE), audio = sid(TrackSource.MICROPHONE);
  if (!video || !audio) return { problem: 'Share your screen and switch on your microphone first, then press Record again.' };
  const key = `live-recordings/${sessionId}/${Date.now()}.mp4`;
  const info = await eg.startTrackCompositeEgress(room, { file: r2FileOutput(key) }, { audioTrackId: audio, videoTrackId: video });
  return { egressId: info.egressId, key };
}

/**
 * Self-healing finalise: reconcile any 'recording'/'processing' rows for a session against
 * LiveKit's egress state, so recordings still flip to 'ready' even if the webhook is not
 * configured (or was missed). Best-effort — never throws to the caller.
 * `admin` is a service-role Supabase client; pass it in to avoid a circular import.
 */
export async function reconcilePendingRecordings(admin: any, sessionId: string): Promise<void> {
  const eg = egressClient();
  if (!eg) return;
  try {
    const { data: pending } = await admin
      .from('session_recordings')
      .select('id, egress_id, status')
      .eq('session_id', sessionId)
      .in('status', ['recording', 'processing']);
    for (const row of pending ?? []) {
      if (!row.egress_id) continue;
      try {
        const list = await eg.listEgress({ egressId: row.egress_id });
        const info = Array.isArray(list) ? list[0] : (list as any)?.items?.[0];
        if (!info) continue;
        const done = info.status === EgressStatus.EGRESS_COMPLETE;
        const failed = info.status === EgressStatus.EGRESS_FAILED || info.status === EgressStatus.EGRESS_ABORTED;
        if (!done && !failed) continue;
        const file = Array.isArray(info.fileResults) && info.fileResults.length ? info.fileResults[0] : null;
        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (failed) {
          patch.status = 'failed';
          patch.error = info.error || 'Egress failed';
        } else {
          patch.status = 'ready';
          patch.ended_at = new Date().toISOString();
          if (file?.filename) patch.r2_key = String(file.filename).replace(/^\/+/, '');
          if (file?.duration != null) patch.duration_seconds = Math.round(Number(file.duration) / 1e9) || null;
          if (file?.size != null) patch.size_bytes = Number(file.size) || null;
        }
        await admin.from('session_recordings').update(patch).eq('id', row.id);
      } catch { /* per-row best-effort */ }
    }
  } catch { /* best-effort */ }
}

/**
 * An MP4 file output that lands directly in Cloudflare R2 via its S3-compatible API.
 * R2 needs region:'auto', the account endpoint, and path-style addressing.
 */
function r2FileOutput(r2Key: string) {
  return new EncodedFileOutput({
    fileType: EncodedFileType.MP4,
    filepath: r2Key,
    output: {
      case: 's3',
      value: new S3Upload({
        accessKey: process.env.R2_ACCESS_KEY_ID!,
        secret: process.env.R2_SECRET_ACCESS_KEY!,
        bucket: process.env.R2_BUCKET_NAME ?? 'rillcod-assests',
        endpoint: process.env.R2_ENDPOINT!,
        region: 'auto',
        forcePathStyle: true,
      }),
    },
  });
}
