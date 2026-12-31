import { beforeEach, describe, expect, it, vi } from 'vitest';

const seen = vi.hoisted(() => ({ world: {} as any, attach: vi.fn(), join: vi.fn(), onboard: vi.fn(), line: vi.fn(), fix: vi.fn() }));
vi.mock('@/lib/audit/log', () => ({ logAudit: vi.fn() }));
vi.mock('@/lib/sync/student-parent-identity', () => ({ correctChildFromForm: vi.fn(), syncStudentIdentityAcrossStores: seen.fix }));
vi.mock('@/lib/consent/lead-child-links', () => ({ upsertLeadChildLink: seen.line }));
vi.mock('@/lib/consent/onboard-lead-children', () => ({ programLabel: (p: string) => p }));
vi.mock('@/lib/consent/attach-parent', () => ({ attachConsentParentToLead: seen.attach }));
vi.mock('@/lib/students/onboard-student', () => ({ onboardStudent: seen.onboard }));
vi.mock('@/lib/supabase/fetch-all-rows', () => ({ allRows: async (q: any) => q }));
vi.mock('@/lib/parents/form-families', () => ({ readForms: async () => seen.world, linesToClose: () => [], formFamilies: () => [], joinFormFamily: seen.join }));
import { answerReply } from './reply-actions';

const tables: Record<string, any> = { classes: [{ id: 'k', name: 'Regila · Basic 4-6', school_id: 's', status: 'active' }], schools: [{ id: 's', name: 'Regila' }], portal_users: [{ id: 'mum' }], students: [{ id: 'r', full_name: 'Adaeze Chioma Obi', school_id: 's', parent_name: null, parent_phone: null }] };
vi.mock('@/lib/parent-claim/captured', () => ({ isParentCaptured: async () => false }));
vi.mock('@/lib/parents/sibling-links', () => ({ joinFamilyByNumber: async () => null }));
const wrote: string[] = [];
const db = { from: (table: string) => {
  const q: any = new Proxy({}, { get: (_, key) => key === 'then' ? (ok: any) => Promise.resolve({ data: tables[table] ?? [], error: null }).then(ok)
    : /ingle/.test(String(key)) ? async () => ({ data: (tables[table] ?? [])[0] ?? null, error: null })
    : (...a: any[]) => { if (['update', 'upsert', 'delete', 'insert'].includes(String(key))) wrote.push(`${table}.${String(key)}:${JSON.stringify(a[0] ?? '')}`); return q; } });
  return q;
} };
const world = (email: string, heldBy = new Map()) => ({
  leads: [{ id: 'f', form_id: null, email, school_id: 's', status: 'new', submitted_at: new Date().toISOString(), response_data: { parent_name: 'Mrs Obi', parent_email: email, parent_whatsapp: '+2348031234567', children: [{ name: 'Adaeze Chioma Obi', class: 'Basic 4', age: '9' }] } }],
  learners: [{ id: 'ada', rowId: 'r', full_name: 'Adaeze Chioma Obi', school_id: 's', grade: 'Basic 4', class_id: 'k', parent_phone: null, parent_email: null }],
  parents: [{ id: 'dad', full_name: 'Mr Obi', email: 'dad@x.test', phone: null }], heldBy, closed: new Set(), refused: new Set(), joinedAlone: new Set(),
});
const say = (body: object) => answerReply(db, {}, { id: 'staff' }, { leadId: 'f', childIndex: 0, ...body });

describe('what staff answer about a child on a form', () => {
  beforeEach(() => { vi.clearAllMocks(); wrote.length = 0; seen.attach.mockResolvedValue({ ok: true, parentId: 'mum', created: true }); seen.join.mockResolvedValue(true); });

  it('joins the child and says when the parent login is new, so it can be sent', async () => {
    seen.world = world('mum@x.test');
    expect(await say({ action: 'join', learnerId: 'ada' })).toEqual({ ok: true, newParent: true });
    expect(seen.join).toHaveBeenCalledOnce();
  });
  it('never takes a child from the parent who has them', async () => {
    seen.world = world('mum@x.test', new Map([['r', 'dad']]));
    expect(await say({ action: 'join', learnerId: 'ada' })).toMatchObject({ ok: false, error: 'Adaeze Chioma Obi is already with Mr Obi.' });
    expect(seen.attach).not.toHaveBeenCalled();
    expect(await say({ action: 'already', learnerId: 'ada' })).toEqual({ ok: true });
    expect(wrote.some((w) => w.startsWith('form_lead_child_links.upsert') && w.includes('"settled":true'))).toBe(true);
    expect(seen.join).not.toHaveBeenCalled();
  });
  it('keeps a phone-only parent: the number is saved and no account is made', async () => {
    seen.world = world('');
    expect(await say({ action: 'join', learnerId: 'ada' })).toEqual({ ok: true });
    expect(seen.attach).not.toHaveBeenCalled();
    expect(wrote.some((w) => w.startsWith('students.update') && w.includes('+2348031234567'))).toBe(true);
  });
  it('lets staff correct the name, gender, age and class, and keeps what the parent sent', async () => {
    seen.world = world('mum@x.test');
    expect(await say({ action: 'correct', name: 'Adaeze Grace Obi', gender: 'female', grade: 'Basic 5', age: 10 })).toEqual({ ok: true });
    const saved = JSON.parse(wrote.find((w) => w.startsWith('form_leads.update'))!.replace('form_leads.update:', '')).response_data;
    expect(saved.children[0]).toMatchObject({ name: 'Adaeze Grace Obi', gender: 'female', class: 'Basic 5', age: '10' });
    expect(saved.submission_snapshot.children[0].name).toBe('Adaeze Chioma Obi');
    expect(await say({ action: 'correct', name: 'Ada', gender: 'female' })).toMatchObject({ ok: false, status: 400 });
    expect(await say({ action: 'correct', name: 'Ada Obi', age: 90 })).toMatchObject({ ok: false, status: 400 });
  });
  it('puts the corrected details on the learner when they join', async () => {
    seen.world = world('mum@x.test');
    await say({ action: 'join', learnerId: 'ada' });
    expect(seen.fix).not.toHaveBeenCalled();
    Object.assign(seen.world.leads[0].response_data.children[0], { corrected_on: new Date().toISOString(), gender: 'female' });
    await say({ action: 'join', learnerId: 'ada' });
    expect(seen.fix).toHaveBeenCalledWith(db, 'ada', { full_name: 'Adaeze Chioma Obi', gender: 'female', age: 9 }, 'overwrite');
  });
  it('refuses a learner or class that was never offered', async () => {
    seen.world = world('mum@x.test');
    expect(await say({ action: 'join', learnerId: 'someone' })).toMatchObject({ ok: false, status: 400 });
    expect(await say({ action: 'add', classId: 'other-school' })).toMatchObject({ ok: false, status: 400 });
    expect(await answerReply(db, {}, { id: 'staff' }, { leadId: 'elsewhere', childIndex: 0, action: 'join' })).toMatchObject({ ok: false, status: 409 });
  });
});
