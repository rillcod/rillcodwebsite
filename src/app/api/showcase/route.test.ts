import { beforeEach, describe, expect, it, vi } from 'vitest';

const ROOM = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222', KID = '33333333-3333-4333-8333-333333333333', PIC = '44444444-4444-4444-8444-444444444444', POST_ID = '55555555-5555-4555-8555-555555555555';
const state = vi.hoisted(() => ({ rows: {} as Record<string, any>, done: [] as any[], me: { id: 't', role: 'teacher', school_id: 's1', class_id: null } as any, removed: [] as string[] }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const answer = { data: state.rows[table] ?? null, error: null };
      const chain: any = { select: () => chain, eq: () => chain, order: () => chain, limit: () => chain, maybeSingle: async () => answer, then: (go: any) => Promise.resolve(answer).then(go) };
      for (const act of ['insert', 'update', 'delete']) chain[act] = (row: any) => { state.done.push([table, act, row]); return Object.assign(Promise.resolve({ error: null }), { eq: async () => ({ error: null }) }); };
      return chain;
    },
  }),
}));
vi.mock('@/lib/consent/forms-on-file', () => ({ formsOnFile: async (_db: unknown, ids: string[]) => ids.slice(0, 1) }));
vi.mock('@/lib/schools/gallery-media', () => ({ removeMedia: async (_db: unknown, id: string) => { state.removed.push(id); } }));
vi.mock('@/lib/server/showcase-access', () => ({ signedIn: async () => state.me, manages: async () => (id: string | null) => id === ROOM, classOf: (row: any) => row.class_id ?? row.portal_users?.class_id ?? null, maySee: () => false }));
import { DELETE, GET, POST } from './route';

const send = async (handler: typeof POST, body: unknown) => { const res = await handler({ json: async () => body } as any); return { status: res.status, body: await res.json() }; };
const post = { room: ROOM, media: PIC, title: 'Our robot', about: 'It turns.', everyone: false };

beforeEach(() => {
  state.done = []; state.removed = [];
  state.me = { id: 't', role: 'teacher', school_id: 's1', class_id: null };
  state.rows = { classes: { school_id: 's1' }, school_gallery_media: { id: PIC, school_id: 's1', title: 'x', media_type: 'video', r2_key: 'k', uploaded_by: 't' }, portal_users: { id: KID, class_id: ROOM, school_id: 's1' } };
});

describe('posting a class photo or video', () => {
  it('keeps it for the class and the school unless the teacher chooses the website', async () => {
    expect((await send(POST, post)).body.data).toEqual({ title: 'Our robot', online: false });
    expect(state.done).toEqual([['showcase_items', 'insert', expect.objectContaining({ item_type: 'class', class_id: ROOM, school_id: 's1', student_id: null, is_published: false, file_url: `gallery/${PIC}/video` })]]);
  });
  it('goes on the website only when the parents agreed', async () => {
    expect((await send(POST, { ...post, everyone: true })).status).toBe(400);
    expect(state.done).toEqual([]);
    expect((await send(POST, { ...post, everyone: true, agreed: true })).body.data.online).toBe(true);
  });
  it('can be about one learner of that class', async () => {
    await send(POST, { ...post, learner: KID });
    expect(state.done[0][2].student_id).toBe(KID);
    state.rows.portal_users = { id: KID, class_id: OTHER, school_id: 's1' };
    expect((await send(POST, { ...post, learner: KID })).status).toBe(403);
  });
  it('is refused for another class, another school’s file and another teacher’s file', async () => {
    expect((await send(POST, { ...post, room: OTHER })).status).toBe(403);
    state.rows.school_gallery_media.school_id = 's2';
    expect((await send(POST, post)).status).toBe(404);
    Object.assign(state.rows.school_gallery_media, { school_id: 's1', uploaded_by: 'someone' });
    expect((await send(POST, post)).status).toBe(404);
    expect(state.done).toEqual([]);
  });
  it('is deleted with its file, and only by those who manage the class', async () => {
    state.rows.showcase_items = { id: POST_ID, item_type: 'class', file_url: `gallery/${PIC}/video`, class_id: OTHER };
    expect((await send(DELETE, { id: POST_ID })).status).toBe(403);
    state.rows.showcase_items.class_id = ROOM;
    expect((await send(DELETE, { id: POST_ID })).status).toBe(200);
    expect(state.removed).toEqual([PIC]);
    state.rows.showcase_items = { ...state.rows.showcase_items, item_type: 'project' };
    expect((await send(DELETE, { id: POST_ID })).status).toBe(403);
  });
  it('tells only the class teacher whose consent form is in the app', async () => {
    state.rows.portal_users = [{ id: KID }, { id: OTHER }];
    const forms = async (room: string) => { const res = await GET({ nextUrl: new URL(`http://x/?forms=${room}`) } as any); return { status: res.status, body: await res.json() }; };
    expect((await forms(ROOM)).body.data).toEqual({ learners: [KID] });
    expect((await forms(OTHER)).status).toBe(403);
  });
});
