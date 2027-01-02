import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { AUDIT_CATEGORIES, askFor, categoryForAction } from './categories';
import { WATCHED, sayChange, sayFields } from './changes';
import { foldLines, sayLine } from './fold';
import { parseLogQuery } from './log-query';
import { applyLogFilters, nameTheLines } from './log-read';
import { formatAuditItem, formatAuditWho } from './humanize';
import { nameTheAsker, tokenFromCookies } from './name-the-asker';

const line = (over: object) => ({ id: Math.random().toString(), action: 'x', user_id: 'glo', created_at: '2027-01-01T13:59:00Z', ...over });

describe('a line that says little', () => {
  it('does not call work with no name automatic', () => {
    expect(formatAuditWho({ action: 'result.published' } as never).title).toBe('No name was saved');
  });
  it('names the class and school, not the word Class', () => {
    expect(formatAuditItem({ action: 'create_class', resource_type: 'class', about: { klass: 'JSS 1-3', school: 'Hill School' } } as never)).toBe('JSS 1-3 at Hill School');
  });
});

describe('what the tables write down by themselves', () => {
  it('has plain words and a group for every table the database watches, and no other', () => {
    const sql = readFileSync('supabase/migrations/20270102000003_every_change_is_written_down.sql', 'utf8');
    const watched = [...sql.matchAll(/^ {4}\('([a-z_]+)', '/gm)].map((m) => m[1]);
    expect([...watched].sort()).toEqual([...WATCHED].sort());
    for (const table of watched) expect(categoryForAction(`${table}.changed`), table).not.toBeNull();
    // The server takes up to 40 patterns at once.
    for (const c of AUDIT_CATEGORIES) expect(parseLogQuery(new URLSearchParams({ event_type: askFor(c) })).ok, c.id).toBe(true);
  });

  it('says it the way a person would', () => {
    expect(sayChange('attendance.added', { rows: 25 })).toBe('Added 25 attendance marks');
    expect(sayChange('announcements.removed', { rows: 1 })).toBe('Removed an announcement');
    expect(sayChange('create_class')).toBeNull();
    expect(sayFields({ rows: 1, names: ['Testa Learner'], fields: ['phone', 'class_id'], phone: '0803' }, { phone: null, class_id: 'a' })).toBe('Testa Learner. phone: empty → 0803, class');
    expect(sayFields({ rows: 3, names: ['A', 'B'] })).toBe('A, B and 1 more');
  });

  it('never repeats what a setting holds', () => {
    expect(sayFields({ rows: 1, names: ['pay_key'], fields: ['value'], value: '(not shown)' }, { value: '(not shown)' })).toBe('pay_key. the setting');
  });
});

describe('one press is one line', () => {
  it('puts the children of one class together by name, and keeps another class apart', () => {
    const put = (name: string, to: string, at: string) => line({ action: 'student_direct_claimed_to_class', created_at: at, new_values: { to_class_id: to, to_class_name: to, student_name: name } });
    const out = foldLines([put('Ada', 'JSS', '2027-01-01T14:10:00Z'), put('Bem', 'JSS', '2027-01-01T14:00:00Z'), put('Cy', 'SS', '2027-01-01T13:59:58Z')]);
    expect(out.map((l) => 1 + (l.more?.length ?? 0))).toEqual([2, 1]);
    expect(sayLine(out[0])).toBe('2 learners: Ada, Bem. JSS');
  });

  it('lets the line that says most lead, and never joins two people or two schools', () => {
    const own = (over = {}) => line({ action: 'portal_users.added', new_values: { rows: 1 }, ...over });
    const out = foldLines([own(), line({ action: 'class_learners_added', new_values: { summary: 'Added 18 new learners' } }), own({ action: 'students.added' }), own({ user_id: 'amy' }), own({ about_school: 'a' }), own({ about_school: 'b' })]);
    expect(out[0].action).toBe('class_learners_added');
    expect(out.reduce((n, l) => n + 1 + (l.more?.length ?? 0), 0)).toBe(6);
    expect(out.find((l) => l.user_id === 'amy')?.more).toBeUndefined();
    for (const l of out) expect(new Set([l, ...(l.more ?? [])].map((x: any) => x.about_school).filter(Boolean)).size).toBeLessThan(2);
  });

  it('keeps two different presses apart', () => {
    expect(foldLines([line({ action: 'create_class' }), line({ action: 'delete_class' })])).toHaveLength(2);
  });
});

describe('asking the record', () => {
  it('takes a day as the whole day in Nigeria, so "Today" holds today', () => {
    const q = parseLogQuery(new URLSearchParams({ from: '2027-01-02', to: '2027-01-02' }));
    expect(q.ok && [new Date(q.value.from!).toISOString(), new Date(q.value.to!).toISOString()]).toEqual(['2027-01-01T23:00:00.000Z', '2027-01-02T22:59:59.999Z']);
  });

  it('searches every record, and lets no sign through that could change the question', () => {
    const q = parseLogQuery(new URLSearchParams({ type: 'audit', q: 'Glo),role.eq.admin%"*' }));
    expect(q.ok && q.value.words).toBe('Glo role.eq.admin');
    const calls: string[] = [], db: any = new Proxy({}, { get: (_t, k) => (...a: unknown[]) => { calls.push(`${String(k)} ${a.join(' ')}`); return db; } });
    if (q.ok) applyLogFilters(db, q.value, { ok: true, scope: 'all' }, { schools: ['s1'], people: ['p1'], classes: [], words: 'Glo' });
    expect(calls.at(-1)).toContain('user_id.in.(p1),record_id.in.(p1),about_school.in.(s1)');
  });

  it('puts names beside old lines that saved only ids', async () => {
    const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    const tables: Record<string, any[]> = { portal_users: [{ id: id(1), full_name: 'Testa Learner', role: 'student' }], schools: [{ id: id(2), name: 'Hill' }], classes: [{ id: id(3), name: 'JSS' }], class_sessions: [{ id: id(4), class_id: id(3) }] };
    const db = { from: (t: string) => ({ select: () => ({ in: async (_c: string, ids: string[]) => ({ data: tables[t].filter((r) => ids.includes(r.id)), error: null }) }) }) };
    const [a, b] = await nameTheLines(db, [{ record_id: id(1), about_school: id(2), new_values: { to_class_id: id(3) } }, { record_id: null, new_values: { session_id: id(4), record_ids: [id(1)] } }]);
    expect(a.about).toEqual({ learner: 'Testa Learner', school: 'Hill', klass: 'JSS' });
    expect(b.about).toEqual({ klass: 'JSS', people: ['Testa Learner'] });
  });
});

describe('who pressed the button', () => {
  const token = (sub: string) => `h.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.s`, at = { url: 'https://db.test', serverKey: 'server' };
  const make = (now: string | null, ok = true) => {
    const sent: Headers[] = [];
    const real = (async (_i: unknown, init?: RequestInit) => { sent.push(new Headers(init?.headers)); return new Response('{}', { status: ok ? 200 : 401 }); }) as typeof fetch;
    return { sent, go: nameTheAsker(real, at, async () => now) };
  };
  const save = (go: typeof fetch, headers = {}) => go('https://db.test/rest/v1/classes', { method: 'POST', headers: { apikey: 'server', ...headers } });
  const login = (go: typeof fetch, t: string) => go('https://db.test/auth/v1/user', { headers: { authorization: `Bearer ${t}` } });

  it('names the person the login service has confirmed', async () => {
    const { sent, go } = make(token('glo'));
    await login(go, token('glo')); await save(go);
    expect(sent[1].get('x-rillcod-actor')).toBe('glo');
  });

  it('names nobody for a made-up login, a refused one, or a name sent from outside', async () => {
    const a = make(token('boss')); await save(a.go, { 'x-rillcod-actor': 'boss' });
    expect(a.sent[0].get('x-rillcod-actor')).toBeNull();
    const b = make(token('boss'), false); await login(b.go, token('boss')); await save(b.go);
    expect(b.sent[1].get('x-rillcod-actor')).toBeNull();
  });

  it('adds nothing to a save made with a browser key, and nothing outside our database', async () => {
    const { sent, go } = make(token('glo')); await login(go, token('glo')); await save(go, { apikey: 'public' });
    await go('https://elsewhere.test/rest/v1/x', { method: 'POST', headers: { apikey: 'server' } });
    expect([sent[1], sent[2]].map((h) => h.get('x-rillcod-actor'))).toEqual([null, null]);
  });

  it('reads the login out of one cookie or several', () => {
    const text = `base64-${Buffer.from(JSON.stringify({ access_token: 'abc' })).toString('base64url')}`;
    expect(tokenFromCookies([{ name: 'sb-x-auth-token', value: text }])).toBe('abc');
    expect(tokenFromCookies([{ name: 'sb-x-auth-token.1', value: text.slice(9) }, { name: 'sb-x-auth-token.0', value: text.slice(0, 9) }])).toBe('abc');
    expect(tokenFromCookies([{ name: 'other', value: 'x' }])).toBeNull();
  });
});
