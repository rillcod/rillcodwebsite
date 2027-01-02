import { beforeEach, describe, expect, it, vi } from 'vitest';

const r2 = vi.hoisted(() => ({ copied: [] as string[], gone: [] as string[] }));
vi.mock('@/lib/r2/client', () => ({ r2Copy: async (a: string, b: string) => { r2.copied.push(`${a} > ${b}`); }, r2Delete: async (k: string) => { r2.gone.push(k); } }));
import { dropKeptFile, keepInLibrary, keptItems, storedBytes } from './keep-in-library';

let T: Record<string, any[]>, broken = '';
const db: any = {
  from(table: string) {
    let rows = T[table] ?? [], added: any = null, drop = false, one = false;
    const q: any = {
      select: () => q, order: () => q, limit: () => q, range: () => q, single: () => { one = true; return q; }, maybeSingle: () => { one = true; return q; },
      eq: (k: string, v: any) => { rows = rows.filter((r) => r[k] === v); return q; }, in: (k: string, v: any[]) => { rows = rows.filter((r) => v.includes(r[k])); return q; },
      like: (k: string, v: string) => { rows = rows.filter((r) => String(r[k]).startsWith(v.slice(0, -1))); return q; },
      insert: (x: any) => { added = { id: `${table}-1`, ...x }; return q; }, delete: () => { drop = true; return q; },
      then: (ok: any) => {
        if (added && broken === table) return Promise.resolve({ data: null, error: { message: 'no' } }).then(ok);
        if (added) { T[table].push(added); rows = [added]; }
        if (drop) T[table] = T[table].filter((r) => !rows.includes(r));
        const out = table === 'files' ? rows.map((r) => ({ ...r, content_library: T.content_library.filter((c) => c.file_id === r.id) })) : rows;
        return Promise.resolve({ data: one ? out[0] ?? null : out, error: null }).then(ok);
      },
    };
    return q;
  },
};
const rec = { id: 'rec', r2_key: 'live-recordings/s/1.webm', status: 'ready', title: null, size_bytes: 100, program_id: 'p', school_id: 'sch' };
beforeEach(() => { r2.copied = []; r2.gone = []; broken = ''; T = { files: [], content_library: [], course_materials: [], session_recordings: [{ id: 'rec', status: 'ready', size_bytes: 100 }] }; });

describe('a good lesson kept in the Library', () => {
  it('gets a file of its own, once, and is counted in the free space', async () => {
    expect(await keepInLibrary(db, rec, { id: 't', role: 'teacher' }, 'Loops')).toBe('content_library-1');
    expect(r2.copied).toEqual(['live-recordings/s/1.webm > kept-lessons/rec.webm']);
    expect(T.content_library[0]).toMatchObject({ title: 'Loops', school_id: 'sch', program_id: 'p', content_type: 'video' });
    expect(await keepInLibrary(db, rec, { id: 't', role: 'teacher' }, 'Loops')).toBe('content_library-1');
    expect(r2.copied).toHaveLength(1);
    expect(await storedBytes(db)).toBe(200);
    expect((await keptItems(db, ['rec', 'other'])).get('rec')).toBe('content_library-1');
  });
  it('is for every school when the office keeps it', async () => {
    await keepInLibrary(db, rec, { id: 'a', role: 'admin' }, 'Loops');
    expect(T.content_library[0].school_id).toBeNull();
  });
  it('leaves nothing behind when it cannot be saved, and stops before the free space ends', async () => {
    broken = 'content_library';
    await expect(keepInLibrary(db, rec, { id: 'a', role: 'admin' }, 'Loops')).rejects.toThrow();
    expect([r2.gone, T.files]).toEqual([['kept-lessons/rec.webm'], []]);
    await expect(keepInLibrary(db, { ...rec, size_bytes: 8 * 1024 ** 3 }, { id: 'a', role: 'admin' }, 'Loops')).rejects.toThrow(/space/);
    await expect(keepInLibrary(db, { ...rec, status: 'recording' }, { id: 'a', role: 'admin' }, 'Loops')).rejects.toThrow(/not ready/);
  });
  it('gives the space back when taken out, unless a course still shows it', async () => {
    await keepInLibrary(db, rec, { id: 'a', role: 'admin' }, 'Loops');
    const file = T.files[0]; T.content_library = []; T.course_materials = [{ id: 'm', file_url: file.public_url }];
    expect(await dropKeptFile(db, file.id)).toBe(false);
    T.course_materials = [];
    expect(await dropKeptFile(db, file.id)).toBe(true);
    expect([r2.gone, T.files]).toEqual([['kept-lessons/rec.webm'], []]);
    T.files = [{ id: 'x', storage_path: 'global/a.pdf' }];
    expect(await dropKeptFile(db, 'x')).toBe(false);
  });
});
