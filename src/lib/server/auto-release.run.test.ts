import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ overview: {} as any, release: vi.fn(), tell: vi.fn(), mustFix: [] as any[], settings: new Map<string, string>() }));
vi.mock('@/lib/server/release-overview', () => ({ releaseOverview: async () => ({ overview: h.overview, content: { terms: [1] } }) }));
vi.mock('@/lib/server/release-curriculum', () => ({ RELEASE_SOURCE: {}, releaseCurriculum: h.release }));
vi.mock('@/lib/programmes/own-learner', () => ({ askOffice: h.tell }));
vi.mock('@/lib/qa/academicQualityEngine', () => ({ runAcademicQualityEngine: () => ({ mustFix: h.mustFix }) }));
import { holdRelease, releaseReadyCourses } from './auto-release';

const rows: Record<string, any[]> = {
  course_curricula: [{ id: 'c1', course_id: 'k1' }],
  academic_curriculum_releases: [{ audience_label: 'All assigned learner levels', grade_key: null, published_by: 'gone' }],
  portal_users: [{ id: 'admin1' }],
};
const db = { from: (table: string) => {
  let key = '';
  const query: any = new Proxy({}, { get: (_, name) => {
    if (name === 'then') return (ok: any) => ok({ data: rows[table], error: null });
    if (name === 'maybeSingle') return async () => ({ data: h.settings.has(key) ? { value: h.settings.get(key) } : null, error: null });
    if (name === 'upsert') return async (row: any) => { h.settings.set(row.key, row.value); return { error: null }; };
    return (...args: any[]) => { if (table === 'app_settings' && name === 'eq') key = args[1]; return query; };
  } });
  return query;
} };
const day = (n: number) => ({ now: new Date(Date.UTC(2026, 11, n, 6)) });

beforeEach(() => {
  h.settings.clear(); h.mustFix = []; h.release.mockReset(); h.tell.mockReset();
  h.tell.mockResolvedValue(true);
  h.release.mockResolvedValue({ status: 201, body: { data: { assignment: { applied_count: 31 } } } });
  h.overview = { curriculumId: 'c1', courseTitle: 'Scratch', session: '2026/2027', term: 2, termLabel: 'Second Term', starts: '2027-01-08', running: false, step: 'release', note: 'Part 2: 10 weeks added.',
    rows: [{ label: 'Part 2', written: 10, released: 0, past: false }] };
});

describe('the daily release run', () => {
  it('tells the office first and releases the next day', async () => {
    expect((await releaseReadyCourses(db, day(27))).announced).toEqual(['Scratch']);
    expect(h.release).not.toHaveBeenCalled();
    expect((await releaseReadyCourses(db, day(28))).released).toEqual(['Scratch']);
    expect(h.release.mock.calls[0][1]).toMatchObject({ curriculumId: 'c1', effectiveTermNumber: 2, actorId: 'admin1' });
    expect(h.release.mock.calls[0][1].expectedHash).toBeTruthy();
  });
  it('never releases what is held, and starts a new day when it is let go', async () => {
    await releaseReadyCourses(db, day(27));
    await holdRelease(db, 'c1', true);
    await releaseReadyCourses(db, day(28));
    expect(h.release).not.toHaveBeenCalled();
    await holdRelease(db, 'c1', false);
    expect((await releaseReadyCourses(db, day(29))).announced).toEqual(['Scratch']);
    expect(h.release).not.toHaveBeenCalled();
  });
  it('keeps a hold pressed while the notice was being sent', async () => {
    h.tell.mockImplementationOnce(async () => { await holdRelease(db, 'c1', true); return true; });
    await releaseReadyCourses(db, day(27));
    await releaseReadyCourses(db, day(29));
    expect(h.release).not.toHaveBeenCalled();
  });
  it('does not start the day when nobody could be told', async () => {
    h.tell.mockResolvedValueOnce(false);
    expect((await releaseReadyCourses(db, day(27))).stopped).toEqual(['Scratch']);
    expect((await releaseReadyCourses(db, day(28))).announced).toEqual(['Scratch']);
    expect(h.release).not.toHaveBeenCalled();
  });
  it('stops rather than guesses when its own record is damaged', async () => {
    h.settings.set('curriculum_auto_release:c1', '{broken');
    expect((await releaseReadyCourses(db, day(27))).stopped).toEqual(['Scratch']);
    expect(h.release).not.toHaveBeenCalled();
  });
  it('tells the office when a release fails, and tries again', async () => {
    await releaseReadyCourses(db, day(27));
    h.release.mockResolvedValueOnce({ status: 500, body: { error: 'no answer' } });
    expect((await releaseReadyCourses(db, day(28))).stopped).toEqual(['Scratch']);
    expect(h.tell.mock.calls.at(-1)![1].message).toContain('no answer');
    expect((await releaseReadyCourses(db, day(29))).released).toEqual(['Scratch']);
  });
  it('says what is missing instead of releasing', async () => {
    h.overview.rows[0].written = 3;
    await releaseReadyCourses(db, day(27));
    expect(h.tell.mock.calls[0][1].message).toContain('Part 2 has only 3 weeks written');
    expect(h.settings.size).toBe(0);
  });
});
