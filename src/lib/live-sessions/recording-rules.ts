/** What both sides of a class recording agree on: the teacher's browser that makes it and the server that keeps it. */

/** R2 wants every part but the last to be at least 5 MB, and all of them exactly the same size. */
export const PART_BYTES = 5 * 1024 * 1024;
/** No part from our recorder is larger. */
export const MOST_PART_BYTES = PART_BYTES;
export const MOST_PARTS = 600;
/** Our free storage is 10 GB for everything, so recordings stop well before it. */
export const MOST_STORED_BYTES = 7 * 1024 ** 3;

/** A phone plays MP4 best. The first one this browser can make is used. */
export const KINDS = [
  { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4', type: 'video/mp4' },
  { mime: 'video/webm;codecs=vp9,opus', ext: 'webm', type: 'video/webm' },
  { mime: 'video/webm;codecs=vp8,opus', ext: 'webm', type: 'video/webm' },
  { mime: 'video/webm', ext: 'webm', type: 'video/webm' },
] as const;
export type Ext = (typeof KINDS)[number]['ext'];
export const typeOf = (key: string) => (key.endsWith('.webm') ? 'video/webm' : 'video/mp4');

/** Writing on a screen hardly moves, so this stays small: about 150 MB for an hour. */
export const PICTURE = { width: 1280, height: 720, perSecond: 6, bits: 300_000, voiceBits: 48_000 } as const;

export function keepUntil(today: string, days: number): string {
  return new Date(Date.parse(`${today}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** A lesson recorded in a browser does not say how long it is. Looking at its far end once makes the player find out, so the bar can be dragged. */
export function findLength(video: HTMLVideoElement) {
  if (Number.isFinite(video.duration)) return;
  const back = () => { video.removeEventListener('durationchange', back); if (Number.isFinite(video.duration)) video.currentTime = 0; };
  video.addEventListener('durationchange', back);
  video.currentTime = 1e7;
}

/** Who was expected and never came in. A class nobody joined was a test, or did not hold, so nobody is told. */
export function whoMissed<T extends { id: string }>(expected: readonly T[], came: ReadonlySet<string>): T[] {
  return expected.some((p) => came.has(p.id)) ? expected.filter((p) => !came.has(p.id)) : [];
}

/** Draws one picture inside another without stretching it. */
export function fitInside(w: number, h: number, boxW: number, boxH: number) {
  if (!(w > 0) || !(h > 0)) return null;
  const scale = Math.min(boxW / w, boxH / h);
  const width = Math.round(w * scale), height = Math.round(h * scale);
  return { x: Math.round((boxW - width) / 2), y: Math.round((boxH - height) / 2), width, height };
}
