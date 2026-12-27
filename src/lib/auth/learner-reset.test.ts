import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ sent: [] as any[], linked: [] as any[], details: {} as any, saved: [] as any[], failSend: false, tokenWorks: true, code: null as string | null }));
vi.mock('@/services/notifications.service', () => ({ notificationsService: { sendExternalEmail: async (m: any) => { if (state.failSend) throw new Error('down'); state.sent.push(m); } } }));
vi.mock('@/lib/parents/links', () => ({ getParentsForStudentPortalId: async () => state.linked }));
vi.mock('@/lib/parent-claim/resolve', () => ({ resolveStudentFromCode: async () => state.code }));
vi.mock('@/lib/audit/log', () => ({ logAudit: async () => undefined }));
vi.mock('@/lib/students/learner-details', () => ({
  readLearnerDetails: async () => state.details, roughBirthday: (v: any) => !v,
  saveLearnerDetails: async (_db: any, id: string, said: any, by: any) => { state.saved.push({ id, said, by }); return { saved: [], asked: said.full_name ? ['full_name'] : [] }; },
}));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { verifyOtp: async () => (state.tokenWorks ? { data: { user: { id: 'kid' }, session: { access_token: 'jwt' } }, error: null } : { data: {}, error: { message: 'expired' } }) } }) }));
import { askLearnerReset, buildLearnerResetEmail, findLearner, finishLearnerReset, hideEmail } from './learner-reset';

let t: Record<string, any[]>;
let passwords: any[];
const db: any = {
  auth: { admin: {
    generateLink: async () => ({ data: { properties: { hashed_token: 'a+b/c' } }, error: null }),
    updateUserById: async (id: string, change: any) => { passwords.push({ id, ...change }); return { error: null }; },
    signOut: async () => ({ error: null }),
  } },
  from: (name: string) => {
    const tests: Array<(r: any) => boolean> = [];
    const rows = () => (t[name] ?? []).filter((r) => tests.every((x) => x(r)));
    const q: any = {
      select: () => q, limit: () => q, gte: () => q,
      not: (k: string) => { tests.push((r) => r[k] !== true); return q; },
      eq: (k: string, v: any) => { tests.push((r) => r[k] === v); return q; },
      in: (k: string, v: any[]) => { tests.push((r) => v.includes(r[k])); return q; },
      insert: async (r: any[]) => { t[name].push(...r); return { error: null }; },
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then: (ok: any) => Promise.resolve({ data: rows(), error: null }).then(ok),
    };
    return q;
  },
};
const kid = { id: 'kid', full_name: 'Ada Obi', email: 'ada1@rillcod.com', class_id: 'c1' };
const mum = { id: 'mum', full_name: 'Mrs Obi', email: 'mum@gmail.com', phone: null };

beforeEach(() => {
  Object.assign(state, { sent: [], linked: [mum], details: { gender: null, date_of_birth: null }, saved: [], failSend: false, tokenWorks: true, code: null });
  passwords = [];
  t = {
    portal_users: [{ ...kid, role: 'student' }, { ...mum, role: 'parent', is_active: true }, { id: 'boss', role: 'admin', is_active: true }, { id: 'sir', role: 'teacher', email: 'sir@rillcod.com', is_active: true }],
    classes: [{ id: 'c1', name: 'Basic 4', teacher_id: 'sir' }], notifications: [],
  };
});

describe('finding the learner', () => {
  it('takes the username, the whole login or the card code, and never a teacher', async () => {
    expect((await findLearner(db, ' Ada1 '))?.id).toBe('kid');
    expect((await findLearner(db, 'ada1@rillcod.com'))?.id).toBe('kid');
    expect(await findLearner(db, 'sir')).toBeNull();
    state.code = 'kid';
    expect((await findLearner(db, 'RC-12345678'))?.id).toBe('kid');
  });
});

describe('where the reset goes', () => {
  it('goes to the joined parent, shows only a hint of the address, and changes nothing yet', async () => {
    expect(await askLearnerReset(db, kid, 'https://x.test')).toEqual({ sentTo: ['m•••@gmail.com'] });
    expect(state.sent[0].to).toBe('mum@gmail.com');
    expect(state.sent[0].html).toContain('child=a%2Bb%2Fc');
    expect(passwords).toEqual([]);
    expect(t.notifications).toEqual([]);
  });

  it('tells the class teacher once when no parent can be emailed', async () => {
    state.linked = [{ ...mum, email: 'mum@rillcod.com' }];
    expect(await askLearnerReset(db, kid, 'https://x.test')).toEqual({ teacher: true });
    await askLearnerReset(db, kid, 'https://x.test');
    expect(t.notifications).toHaveLength(1);
    expect(t.notifications[0]).toMatchObject({ user_id: 'sir', action_url: '/dashboard/classes/c1' });
    expect(state.sent).toEqual([]);
  });

  it('tells the office when the class has no teacher, and the teacher when the email fails', async () => {
    state.linked = [];
    t.classes[0].teacher_id = null;
    await askLearnerReset(db, kid, 'https://x.test');
    expect(t.notifications[0].user_id).toBe('boss');
    t.notifications = [];
    t.classes[0].teacher_id = 'sir';
    Object.assign(state, { linked: [mum], failSend: true });
    expect(await askLearnerReset(db, kid, 'https://x.test')).toEqual({ teacher: true });
    expect(t.notifications[0].user_id).toBe('sir');
  });

  it('does not use a parent account that is closed', async () => {
    t.portal_users[1].is_active = false;
    expect(await askLearnerReset(db, kid, 'https://x.test')).toEqual({ teacher: true });
  });
});

describe('finishing from the link', () => {
  it('changes the password and keeps the answers in the parent’s name', async () => {
    expect(await finishLearnerReset(db, 'tok', 'newpass12', { gender: 'female', full_name: 'Ada B Obi' })).toEqual({ login: 'ada1@rillcod.com', asked: true });
    expect(passwords).toEqual([{ id: 'kid', password: 'newpass12' }]);
    expect(state.saved[0].by).toMatchObject({ id: 'mum', name: 'Mrs Obi' });
  });

  it('refuses a used link, and a link that is not for a learner', async () => {
    state.tokenWorks = false;
    expect(await finishLearnerReset(db, 'tok', 'newpass12', {})).toBeNull();
    state.tokenWorks = true;
    t.portal_users[0].role = 'teacher';
    expect(await finishLearnerReset(db, 'tok', 'newpass12', {})).toBeNull();
    expect(passwords).toEqual([]);
  });
});

it('keeps names safe in the email and shows a hint of an address', () => {
  const { html } = buildLearnerResetEmail({ parentName: '<b>x</b>', learner: { full_name: 'Ada <i>', email: 'a@rillcod.com' }, link: 'https://x.test', missing: ['birthday'] });
  expect(html).not.toMatch(/<b>x|Ada <i>/);
  expect(html).toContain('birthday');
  expect(hideEmail('mrs.obi@gmail.com')).toBe('m•••@gmail.com');
});
