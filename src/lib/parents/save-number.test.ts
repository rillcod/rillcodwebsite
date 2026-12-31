import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ captured: false, family: null as null | { parentId: string; email: null } }));
vi.mock('@/lib/parent-claim/captured', () => ({ isParentCaptured: vi.fn(async () => state.captured) }));
vi.mock('./sibling-links', () => ({ joinFamilyByNumber: vi.fn(async () => state.family) }));
import { parentNumber, saveParentNumber } from './save-number';
import { joinFamilyByNumber } from './sibling-links';

let row: Record<string, any>, account: Record<string, any>, answers: Array<Record<string, unknown>>, failOn = '';
const db = {
  from(table: string) {
    let patch: Record<string, any> | null = null;
    const where: Array<[string, unknown]> = [];
    const run = () => {
      if (patch && failOn === table) return { data: null, error: { message: 'no' } };
      if (table === 'join_answers') { if (patch) for (const one of answers) if (where.every(([k, v]) => one[k] === v)) Object.assign(one, patch); return { data: null, error: null }; }
      const target = table === 'students' ? row : account;
      if (patch) Object.assign(target, patch);
      return { data: { ...target }, error: null };
    };
    const chain: any = {
      select: () => chain, update: (next: Record<string, any>) => { patch = next; return chain; }, eq: (k: string, v: unknown) => { where.push([k, v]); return chain; },
      maybeSingle: async () => run(), then: (done: (value: unknown) => unknown) => Promise.resolve(run()).then(done),
    };
    return chain;
  },
};
const save = (over: Record<string, unknown> = {}) => saveParentNumber(db, { learnerId: 'u1', phone: '0803 123 4567', actorId: 'staff', source: 'class_intake', ...over });

beforeEach(() => {
  row = { id: 's1', full_name: 'Testa Learner', school_id: 'x', parent_name: null, parent_phone: null };
  account = { full_name: 'Testa Learner', school_id: 'x', metadata: { keep: 1 } };
  answers = [{ learner_id: 'u1', phone: '2348031234567', status: 'waiting' }, { learner_id: 'u2', phone: '2348031234567', status: 'waiting' }];
  state.captured = false; state.family = null; failOn = '';
  vi.mocked(joinFamilyByNumber).mockClear();
});

describe('a parent number from any door', () => {
  it('is kept in one shape, and a wrong one is refused', () => {
    expect(['08031234567', '+234 803 123 4567', '8031234567'].map(parentNumber)).toEqual(['+2348031234567', '+2348031234567', '+2348031234567']);
    expect(['0803123456', '08011111111', 'abc'].map(parentNumber)).toEqual([null, null, null]);
    expect(parentNumber(' ')).toBe('');
  });
  it('goes on the record and the account, keeps the rest, and answers the waiting join link of that child only', async () => {
    expect(await save({ name: 'Testa Parent' })).toEqual({ ok: true, phone: '+2348031234567', kept: false, joined: false });
    expect(row).toMatchObject({ parent_phone: '+2348031234567', parent_name: 'Testa Parent' });
    expect(account.metadata).toMatchObject({ keep: 1, parent_phone: '+2348031234567', parent_phone_source: 'class_intake' });
    expect(answers.map((a) => a.status)).toEqual(['yes', 'waiting']);
  });
  it('fills a gap but never replaces, and leaves the name of the other number out', async () => {
    row.parent_phone = '08039999000';
    expect(await save({ onlyIfEmpty: true, name: 'Someone Else' })).toMatchObject({ ok: true, phone: '+2348039999000', kept: true });
    expect(row.parent_name).toBeNull();
    expect(joinFamilyByNumber).not.toHaveBeenCalled();
    expect(answers[0].status).toBe('waiting');
  });
  it('replaces a number that could never work', async () => {
    row.parent_phone = '0803';
    expect(await save({ onlyIfEmpty: true })).toMatchObject({ ok: true, phone: '+2348031234567', kept: false });
  });
  it('lets staff change it, and says when the parent is one we know', async () => {
    row.parent_phone = '08039999000'; state.family = { parentId: 'p', email: null };
    expect(await save()).toMatchObject({ ok: true, phone: '+2348031234567', joined: true });
  });
  it('never touches a parent who confirmed', async () => {
    row.parent_phone = '08039999000'; state.captured = true;
    expect(await save()).toMatchObject({ ok: false, status: 409 });
    expect(row.parent_phone).toBe('08039999000');
  });
  it('says so when it was not saved', async () => {
    failOn = 'students';
    expect(await save()).toMatchObject({ ok: false, status: 500 });
  });
});
