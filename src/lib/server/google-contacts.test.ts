import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const book = vi.hoisted(() => ({ contacts: [] as any[], saved: [] as string[], classes: [] as any[], schools: [] as any[] }));
vi.mock('@/lib/parents/load-phone-contacts', () => ({
  loadPhoneContacts: async () => ({ contacts: book.contacts, classes: book.classes, schools: book.schools }),
  rememberSaved: async (_db: unknown, _me: unknown, _book: unknown, phones: string[]) => { book.saved = phones; },
}));
import { connectGoogle, lock, unlock, updateGoogle } from './google-contacts';

const me = { id: 'office', role: 'admin', school_id: null }, now = new Date('2027-01-10T05:00:00Z');
const parent = (n: number, extra: Record<string, unknown> = {}) => ({ phone: `23480311${String(n).padStart(5, '0')}`, name: `REG Basic4 Child ${n}`, number: 'fine', onWhatsApp: true, quiet: false, classIds: [] as string[], schoolIds: [] as string[], ...extra });

/** A small stand-in for the two tables and for Google. */
function world(link: any = { owner_id: 'office', locked_key: lock('key-1'), busy_until: null }) {
  const tables: Record<string, any[]> = { google_contact_links: link ? [link] : [], google_contact_people: [], phone_contact_saves: [] };
  const db = { from(name: string) {
    let act = 'read', patch: any = null, one = false; const tests: Array<(r: any) => boolean> = [];
    const q: any = {
      select: () => q, order: () => q, range: () => q, limit: () => q,
      eq: (k: string, v: any) => { tests.push((r) => r[k] === v); return q; },
      in: (k: string, v: any[]) => { tests.push((r) => v.includes(r[k])); return q; },
      or: () => { tests.push((r) => !r.busy_until || r.busy_until < now.toISOString()); return q; },
      update: (p: any) => { act = 'update'; patch = p; return q; }, delete: () => { act = 'delete'; return q; },
      upsert: (p: any) => { act = 'upsert'; patch = Array.isArray(p) ? p : [p]; return q; },
      maybeSingle: () => { one = true; return q; },
      then: (done: any) => {
        const hit = tables[name].filter((r) => tests.every((t) => t(r)));
        if (act === 'update') hit.forEach((r) => Object.assign(r, patch));
        if (act === 'delete') tables[name] = tables[name].filter((r) => !hit.includes(r));
        if (act === 'upsert') for (const p of patch) { const old = tables[name].find((r) => r.owner_id === p.owner_id && r.phone === p.phone); if (old) Object.assign(old, p); else tables[name].push({ ...p }); }
        return Promise.resolve({ data: one ? (hit[0] ? { ...hit[0] } : null) : hit.map((r) => ({ ...r })), error: null }).then(done);
      },
    };
    return q;
  } };
  const google = { people: [] as any[], label: [] as string[], calls: [] as string[], token: {} as any, failAfter: 99, labelLate: 0, groups: {} as Record<string, { name: string; in: Set<string> }> };
  vi.stubGlobal('fetch', async (url: string, init?: any) => {
    const path = String(url).replace(/^https:\/\/[^/]+\//, '').split('?')[0], say = (body: any, status = 200) => new Response(JSON.stringify(body), { status });
    google.calls.push(path);
    if (path === 'token') return google.token.error ? say(google.token, 400) : say({ access_token: 'a', ...google.token });
    const body = init?.body ? JSON.parse(init.body) : null;
    if (path.endsWith('/connections')) return say({ connections: google.people });
    if (path.endsWith('batchCreateContacts')) {
      if (google.failAfter-- <= 0) return say({}, 429);
      return say({ createdPeople: body.contacts.map((c: any) => { const p = { resourceName: `people/${google.people.length + 1}`, etag: 'e', names: [{ displayName: c.contactPerson.names[0].givenName }], phoneNumbers: c.contactPerson.phoneNumbers }; google.people.push(p); return { person: { resourceName: p.resourceName } }; }) });
    }
    if (path.endsWith('batchUpdateContacts')) { for (const [id, p] of Object.entries<any>(body.contacts)) google.people.find((x) => x.resourceName === id).names = [{ displayName: p.names[0].givenName }]; return say({}); }
    if (path.endsWith('members:modify')) { if (google.labelLate-- > 0) return say({}, 404); const id = path.replace(/^v1\/|\/members:modify$/g, ''); (body.resourceNamesToAdd ?? []).forEach((x: string) => { google.groups[id].in.add(x); if (google.groups[id].name === 'Rillcod parents') google.label.push(x); }); (body.resourceNamesToRemove ?? []).forEach((x: string) => google.groups[id].in.delete(x)); return say({}); }
    if (path.endsWith('contactGroups')) { if (!body) return say({ contactGroups: Object.entries(google.groups).map(([resourceName, g]) => ({ resourceName, name: g.name, groupType: 'USER_CONTACT_GROUP' })) }); const id = `contactGroups/${Object.keys(google.groups).length + 1}`; google.groups[id] = { name: body.contactGroup.name, in: new Set() }; return say({ resourceName: id }); }
    return say({}, 404);
  });
  return { db, tables, google };
}

describe('parents kept in Google Contacts', () => {
  beforeEach(() => { vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'made-up'); vi.stubEnv('GOOGLE_CONTACTS_CLIENT_ID', 'i'); vi.stubEnv('GOOGLE_CONTACTS_CLIENT_SECRET', 's'); vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('keeps the Google key locked, and notices if it was touched', () => {
    const locked = lock('secret-key');
    expect(locked).not.toContain('secret'); expect(unlock(locked)).toBe('secret-key');
    expect(() => unlock(`${locked.slice(0, -4)}AAAA`)).toThrow();
  });
  it('sends every good number once, in parts of 200, under one label; the next night changes nothing', async () => {
    const { db, google, tables } = world();
    book.contacts = [...Array.from({ length: 250 }, (_, i) => parent(i)), parent(900, { number: 'check' }), parent(901, { quiet: true }), parent(902, { onWhatsApp: false })];
    expect(await updateGoogle(db, me, now)).toEqual({ added: 250, renamed: 0, left: 0, total: 250 });
    expect(google.calls.filter((c) => c.endsWith('batchCreateContacts'))).toHaveLength(2);
    expect([google.people.length, new Set(google.label).size, book.saved.length]).toEqual([250, 250, 250]);
    expect(tables.google_contact_links[0]).toMatchObject({ busy_until: null, problem: null });
    google.calls.length = 0; book.contacts[0].name = 'REG Basic5 Child 0';
    expect(await updateGoogle(db, me, now)).toEqual({ added: 0, renamed: 1, left: 0, total: 250 });
    expect(google.people[0].names[0].displayName).toBe('REG Basic5 Child 0');
    expect(google.calls.some((c) => /Create|modify/.test(c))).toBe(false);
  });
  it('goes on where a stopped run left off, with nobody twice', async () => {
    const { db, google, tables } = world(); google.failAfter = 1;
    book.contacts = Array.from({ length: 250 }, (_, i) => parent(i));
    await expect(updateGoogle(db, me, now)).rejects.toThrow(/slow down/);
    expect(tables.google_contact_links[0]).toMatchObject({ busy_until: null, problem: expect.stringMatching(/tonight/) });
    google.failAfter = 99;
    expect(await updateGoogle(db, me, now)).toMatchObject({ added: 50, total: 250 });
    expect([google.people.length, new Set(google.label).size]).toEqual([250, 250]);
  });
  it('waits for a label that was only just made', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const { db, google } = world(); google.labelLate = 2; book.contacts = [parent(1)];
    const run = updateGoogle(db, me, now);
    await vi.runAllTimersAsync();
    expect(await run).toMatchObject({ added: 1, total: 1 });
    expect(google.label).toEqual(['people/1']);
    vi.useRealTimers();
  });
  it('gives each school its own label, and moves a parent when the child changes school', async () => {
    const { db, google } = world();
    book.schools = [{ id: 's1', name: 'Regila Model School', code: 'REG' }, { id: 's2', name: 'Hilltop School', code: 'HIL' }];
    book.classes = [{ id: 'a', school_id: 's1' }, { id: 'b', school_id: 's2' }];
    book.contacts = [parent(1, { schoolIds: ['s1'] }), parent(2, { schoolIds: ['s2'] }), parent(3, { schoolIds: ['s1', 's2'] })];
    const inside = () => Object.fromEntries(Object.values(google.groups).map((g) => [g.name.split(' ')[1], [...g.in].map((x) => Number(x.slice(7))).sort()]));
    await updateGoogle(db, me, now);
    expect(inside()).toEqual({ parents: [1, 2, 3], REG: [1, 3], HIL: [2, 3] });
    google.calls.length = 0;
    await updateGoogle(db, me, now);
    expect(google.calls.some((c) => /contactGroups/.test(c))).toBe(false);
    book.contacts[0].schoolIds = ['s2'];
    await updateGoogle(db, me, now);
    expect(inside()).toEqual({ parents: [1, 2, 3], REG: [3], HIL: [1, 2, 3] });
    // A label deleted by hand is not made again.
    delete google.groups[Object.keys(google.groups).find((k) => google.groups[k].name.includes('REG'))!];
    book.contacts[1].schoolIds = ['s1'];
    await updateGoogle(db, me, now);
    expect(Object.keys(inside())).toEqual(['parents', 'HIL']);
    book.classes = []; book.schools = [];
  });
  it('does not run twice at once, and says when it is not connected', async () => {
    expect(await updateGoogle(world({ owner_id: 'office', locked_key: 'x', busy_until: '2027-01-10T05:03:00Z' }).db, me, now)).toBe('busy');
    expect(await updateGoogle(world(null).db, me, now)).toBe('off');
  });
  it('asks to connect again when Google has stopped the link', async () => {
    const { db, google, tables } = world(); google.token = { error: 'invalid_grant' };
    await expect(updateGoogle(db, me, now)).rejects.toThrow(/connect again/);
    expect(tables.google_contact_links[0].problem).toMatch(/connect again/);
  });
  it('connects only when contacts were allowed, and starts afresh for another account', async () => {
    const { db, google, tables } = world({ owner_id: 'office', email: 'old@example.com', locked_key: 'x' });
    tables.google_contact_people.push({ owner_id: 'office', phone: '1', resource_name: 'people/1', name: 'n' });
    google.token = { scope: 'openid email', refresh_token: 'r' };
    expect(await connectGoogle(db, 'office', 'c')).toBe('untick');
    google.token = { scope: 'openid https://www.googleapis.com/auth/contacts', refresh_token: 'r', id_token: `x.${Buffer.from('{"email":"new@example.com"}').toString('base64url')}.y` };
    expect(await connectGoogle(db, 'office', 'c')).toBe('on');
    expect(tables.google_contact_people).toEqual([]);
    expect(tables.google_contact_links.at(-1)).toMatchObject({ email: 'new@example.com' });
  });
});
