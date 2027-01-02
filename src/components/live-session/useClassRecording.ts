'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRoomContext } from '@livekit/components-react';
import { Track, type Room } from 'livekit-client';
import { CLASS_ENDED } from '@/lib/live-sessions/end-class';
import { ClassRecorder, recorderKind, type Source } from './class-recorder';

const LOST_MS = 90_000;
/** The recording of each class open in this browser. It outlives the screen, which is rebuilt when the internet returns. */
const going = new Map<string, { recorder: ClassRecorder; id: string; lost?: ReturnType<typeof setTimeout> }>();
const stoppedKey = (sessionId: string) => `rillcod_recording_stopped_${sessionId}`;
const wasStopped = (sessionId: string) => { try { return sessionStorage.getItem(stoppedKey(sessionId)) === '1'; } catch { return false; } };
const rememberStopped = (sessionId: string, yes: boolean) => { try { if (yes) sessionStorage.setItem(stoppedKey(sessionId), '1'); else sessionStorage.removeItem(stoppedKey(sessionId)); } catch { /* private window */ } };

/** Only what this person shares and says. Other people in the room are never read. */
function teacherOnly(room: Room): Source {
  const mine = (source: Track.Source) => { const p = room.localParticipant.getTrackPublication(source); return p?.track && !p.isMuted ? p.track.mediaStreamTrack : null; };
  return {
    screen: () => mine(Track.Source.ScreenShare),
    voices: () => [mine(Track.Source.Microphone), mine(Track.Source.ScreenShareAudio)].filter((t): t is MediaStreamTrack => !!t && t.readyState === 'live'),
  };
}

type Reply = { recording?: boolean; backup?: boolean; auto?: boolean; lastError?: string | null; recordingId?: string; error?: string };
async function call(url: string, init?: RequestInit): Promise<Reply> {
  const res = await fetch(url, { cache: 'no-store', ...init });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'The recording did not work. The class goes on.');
  return json;
}

/** Records the class with our own recorder. LiveKit's recorder is only the backup, for a browser that cannot do it. */
export function useClassRecording(sessionId: string, title: string, others: number, say: (words: string) => void) {
  const room = useRoomContext();
  const url = `/api/live-sessions/${sessionId}/recording`;
  const [on, setOn] = useState(() => going.has(sessionId));
  const [backup, setBackup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(false);
  const told = useRef<string | null>(null);
  const trying = useRef(false);

  const look = useCallback(async () => {
    try {
      const now = await call(url);
      const ours = going.get(sessionId)?.recorder.state === 'recording';
      setOn(ours || !!now.recording); setBackup(!!now.backup); setAuto(!!now.auto && !now.recording);
      if (now.lastError && now.lastError !== told.current) { told.current = now.lastError; say(now.lastError); }
    } catch { /* looked at again shortly */ }
  }, [say, sessionId, url]);
  useEffect(() => { void look(); const timer = setInterval(look, 20_000); return () => clearInterval(timer); }, [look]);

  const stop = useCallback(async () => {
    const own = going.get(sessionId);
    if (own) { going.delete(sessionId); clearTimeout(own.lost); await own.recorder.stop(); }
    else await call(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'stop' }) });
  }, [sessionId, url]);

  const start = useCallback(async () => {
    if (trying.current || going.has(sessionId)) return;
    trying.current = true; setBusy(true);
    try {
      const kind = recorderKind();
      const made = await call(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(kind ? { action: 'start', ext: kind.ext } : { action: 'start', backup: true }) });
      rememberStopped(sessionId, false);
      if (kind && made.recordingId) {
        const id = made.recordingId;
        const recorder = new ClassRecorder(title, teacherOnly(room), kind,
          async (part, body) => { await call(`${url}?recording=${id}&part=${part}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body }); },
          async (seconds) => { await call(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'stop', recordingId: id, seconds }) }); },
          (state) => { if (state === 'saved' || state === 'failed') { going.delete(sessionId); setOn(false); } if (state === 'failed') say('The end of the recording was not saved. What came before it is kept.'); });
        going.set(sessionId, { recorder, id });
      }
      setOn(true); setBackup(!kind);
      say('Recording your screen and your voice. Learners are not recorded.');
    } catch (cause) { say(cause instanceof Error ? cause.message : 'The recording did not start. The class goes on.'); rememberStopped(sessionId, true); }
    finally { trying.current = false; setBusy(false); }
  }, [room, say, sessionId, title, url]);

  const press = useCallback(async () => {
    if (!on) return start();
    setBusy(true); rememberStopped(sessionId, true);
    try { await stop(); setOn(false); say('Recording saved. Learners can watch it again.'); }
    catch (cause) { say(cause instanceof Error ? cause.message : 'The recording did not stop. Please try again.'); }
    finally { setBusy(false); }
  }, [on, say, sessionId, start, stop]);

  // The screen came back after the internet dropped: the same recording goes on with the new tracks.
  useEffect(() => {
    const own = going.get(sessionId);
    if (own) { clearTimeout(own.lost); own.lost = undefined; own.recorder.use(teacherOnly(room)); }
    const ended = (event: Event) => { if ((event as CustomEvent).detail === sessionId && going.has(sessionId)) void stop(); };
    window.addEventListener(CLASS_ENDED, ended);
    return () => {
      window.removeEventListener(CLASS_ENDED, ended);
      const left = going.get(sessionId);
      if (left) left.lost = setTimeout(() => { if (going.get(sessionId) === left) { going.delete(sessionId); void left.recorder.stop(); } }, LOST_MS);
    };
  }, [room, sessionId, stop]);

  // It starts by itself once a learner is in, unless the teacher stopped it in this class.
  useEffect(() => { if (auto && !on && others > 0 && !wasStopped(sessionId) && recorderKind()) void start(); }, [auto, on, others, sessionId, start]);

  return { on, backup, busy, press };
}
