import { beforeEach, describe, expect, it, vi } from 'vitest';
const sent: Array<[string, any]> = [];
let parts: any[] = [];
vi.mock('@/lib/r2/client', () => ({ R2_BUCKET: 'b', r2Delete: vi.fn(), getR2Client: () => ({ send: async (c: any) => {
  sent.push([c.constructor.name, c.input]);
  return c.constructor.name === 'CreateMultipartUploadCommand' ? { UploadId: 'u1' } : c.constructor.name === 'ListPartsCommand' ? { Parts: parts } : {};
} }) }));
vi.mock('@/lib/config/platform-rules', () => ({ loadRules: async () => ({ recording_keep_days: 60, record_classes: true }) }));
import { roomIsLeftOver } from './close-rooms';
import { fitInside, keepUntil, MOST_PART_BYTES, MOST_STORED_BYTES, PART_BYTES, whoMissed } from './recording-rules';
import { finishRecording, RecordingProblem, savePart, startRecording } from './recording-store';

/** Just enough of a table to see what is written and which rows a condition lets through. */
function table(rows: any[]) {
  const from = () => {
    const tests: Array<(r: any) => boolean> = []; let act: any = null;
    const run = () => {
      const hit = rows.filter((r) => tests.every((t) => t(r)));
      if (act?.update) hit.forEach((r) => Object.assign(r, act.update));
      if (act?.remove) hit.forEach((r) => rows.splice(rows.indexOf(r), 1));
      if (act?.insert) { const r = { id: 'r' + (rows.length + 1), ...act.insert }; rows.push(r); return [r]; }
      return hit;
    };
    const q: any = { select: () => q, order: () => q, limit: () => q, range: () => q,
      like: (k: string, v: string) => (tests.push((r) => String(r[k]).startsWith(v.slice(0, -1))), q),
      eq: (k: string, v: unknown) => (tests.push((r) => r[k] === v), q), not: (k: string) => (tests.push((r) => r[k] != null), q),
      update: (v: any) => ((act = { update: v }), q), insert: (v: any) => ((act = { insert: v }), q), delete: () => ((act = { remove: true }), q),
      single: async () => ({ data: run()[0], error: null }), maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (ok: any, no: any) => Promise.resolve({ data: run(), error: null, count: null }).then(ok, no) };
    return q;
  };
  return { from } as any;
}
const session = { id: 's1', title: 'Loops', school_id: null, program_id: null }, now = new Date('2027-01-23T15:00:00Z');
const open = () => ({ id: 'r1', session_id: 's1', r2_key: 'k.mp4', upload_id: 'u1', started_at: now.toISOString(), status: 'recording' });
const did = () => sent.map(([name]) => name);
beforeEach(() => { sent.length = 0; parts = []; });

describe('a class recording', () => {
  it('sends parts of one size, because the storage joins nothing else', () => { expect(PART_BYTES).toBe(5 * 1024 * 1024); expect(MOST_PART_BYTES).toBe(PART_BYTES); });
  it('starts with a last day on it', async () => {
    const rows: any[] = [];
    await startRecording(table(rows), session, 'teacher', 'mp4', now);
    expect(rows[0]).toMatchObject({ status: 'recording', upload_id: 'u1', keep_until: '2027-03-24' });
  });
  it('closes the first piece when the teacher reloads the page', async () => {
    parts = [{ PartNumber: 1, ETag: 'a', Size: 9, LastModified: now }];
    const rows: any[] = [open()];
    await startRecording(table(rows), session, 'teacher', 'mp4', now);
    expect(rows.map((r) => r.status)).toEqual(['ready', 'recording']);
  });
  it('stops before the free storage is full', async () => {
    await expect(startRecording(table([{ id: 'x', session_id: 'old', status: 'ready', size_bytes: MOST_STORED_BYTES + 1 }]), session, 'teacher', 'mp4', now)).rejects.toThrow(RecordingProblem);
    expect(sent).toEqual([]);
  });
  it('joins the parts in order, and only once', async () => {
    parts = [{ PartNumber: 2, ETag: 'b', Size: 5 }, { PartNumber: 1, ETag: 'a', Size: 10 }];
    const rows = [open()], db = table(rows), rec = { ...rows[0] };
    expect(await finishRecording(db, rec, now, 3600)).toBe('ready');
    expect(sent.at(-1)![1].MultipartUpload.Parts.map((p: any) => p.PartNumber)).toEqual([1, 2]);
    expect(rows[0]).toMatchObject({ status: 'ready', size_bytes: 15, duration_seconds: 3600 });
    expect(await finishRecording(db, rec, now)).toBe('already');
  });
  it('keeps nothing when nothing arrived', async () => {
    const rows = [open()];
    expect(await finishRecording(table(rows), { ...rows[0] }, now)).toBe('empty');
    expect(rows).toEqual([]); expect(did()).toContain('AbortMultipartUploadCommand');
  });
  it('takes no part after it was closed', async () => {
    await expect(savePart(table([]), { ...open(), status: 'ready' }, 2, new Uint8Array(3))).rejects.toThrow(/already closed/);
  });
});

describe('who is told', () => {
  const both = [{ id: 'a' }, { id: 'b' }];
  it('names only those who did not come', () => expect(whoMissed(both, new Set(['a']))).toEqual([{ id: 'b' }]));
  it('tells nobody about a class no learner joined', () => expect(whoMissed(both, new Set(['teacher']))).toEqual([]));
});

describe('closing a room, so minutes stop', () => {
  const t = Date.parse('2027-01-23T15:00:00Z'), s = { status: 'live', scheduled_at: '2027-01-23T15:00:00Z', duration_minutes: 120 };
  const after = (minutes: number) => t + minutes * 60_000;
  it('closes at once when the class was ended or removed', () => { expect(roomIsLeftOver({ ...s, status: 'completed' }, true, after(5))).toBe(true); expect(roomIsLeftOver(null, true, after(5))).toBe(true); });
  it('never cuts off a teacher who is still inside', () => expect(roomIsLeftOver(s, true, after(600))).toBe(false));
  it('closes 45 minutes after the end when only learners are left', () => { expect(roomIsLeftOver(s, false, after(160))).toBe(false); expect(roomIsLeftOver(s, false, after(166))).toBe(true); });
});

it('keeps the shape of a shared screen', () => { expect(fitInside(800, 800, 1280, 720)).toEqual({ x: 280, y: 0, width: 720, height: 720 }); expect(fitInside(0, 0, 1280, 720)).toBeNull(); });
it('counts the last day across a month', () => expect(keepUntil('2027-01-31', 1)).toBe('2027-02-01'));
