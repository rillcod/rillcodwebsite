import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ role: 'student', exam: {} as any, sitting: null as any, asked: [] as string[] }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'k1' } }, error: null }) } }) }));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (table: string) => {
      const row = () => (table === 'portal_users' ? { id: 'k1', role: state.role, school_id: null } : table === 'cbt_sessions' ? state.sitting
        : { ...state.exam, cbt_questions: [{ id: 'q1', question_text: 'x', options: ['a', 'b'], order_index: 1, metadata: { answer_right: 'a' } }] });
      const chain: any = { eq: () => chain, limit: () => chain, single: async () => ({ data: row() }), maybeSingle: async () => ({ data: row(), error: null }) };
      chain.select = (what: string) => { if (/cbt_questions\(/.test(what)) state.asked.push(what); return chain; };
      return chain;
    },
  }),
}));
vi.mock('@/lib/cbt/visibility', () => ({ loadCbtStudentProfile: async () => ({ id: 'k1' }), cbtViews: async () => [], cbtExamOpenTo: () => true }));
import { GET } from './route';

const open = () => GET({} as any, { params: Promise.resolve({ id: 'e1' }) });
beforeEach(() => { state.asked = []; state.sitting = null; state.exam = { id: 'e1', is_active: true, created_at: '2026-12-01', term_id: 't', metadata: {} }; });

describe('a learner opening a test', () => {
  it('never gets the right answers while it is open, even after finishing', async () => {
    state.sitting = { id: 's', status: 'passed' };
    const res = await open();
    expect(res.status).toBe(200);
    expect(state.asked[0]).not.toContain('cbt_questions(*)');
    expect((await res.json()).data.cbt_questions[0].metadata).toBeNull();
  });
  it('may look back at their own test, with the answers, once it is closed', async () => {
    state.exam.is_active = false; state.sitting = { id: 's', status: 'pending_grading' };
    expect((await open()).status).toBe(200);
    expect(state.asked[0]).toContain('cbt_questions(*)');
  });
  it('is refused a closed test they never finished', async () => {
    state.exam.is_active = false;
    expect((await open()).status).toBe(403);
    state.sitting = { id: 's', status: 'in_progress' };
    expect((await open()).status).toBe(403);
    state.exam = { ...state.exam, is_active: true, end_date: '2026-01-01T00:00:00Z' };
    expect((await open()).status).toBe(403);
    expect(state.asked).toEqual([]);
  });
});
