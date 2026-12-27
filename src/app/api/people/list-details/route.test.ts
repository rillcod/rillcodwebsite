import { beforeEach, expect, it, vi } from 'vitest';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const state = vi.hoisted(() => ({ caller: null as any, asked: [] as any[], isolated: false }));
vi.mock('@/lib/cards/rbac', () => ({ getStaffContext: async () => state.caller }));
vi.mock('@/lib/server/teacher-scope', () => ({ isTeacherIsolationOn: async () => state.isolated }));
vi.mock('@/lib/crm/scope', () => ({ getIsolatedTeacherContactIds: async () => new Set([A]) }));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q: any = { select: () => q, eq: () => q, in: (column: string, values: string[]) => { state.asked.push([table, column, values]); return q; }, then: (done: any) => done({ data: table === 'portal_users' ? [{ id: A, email: 'a@x.test' }] : [], error: null }) };
      return q;
    },
  }),
}));
import { POST } from './route';

const ask = (ids: unknown[]) => POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ ids }) }) as any);
beforeEach(() => { state.asked = []; state.isolated = false; });

it('answers nobody without a staff account', async () => {
  state.caller = null;
  expect((await ask([A])).status).toBe(401);
});

it('keeps a school to its own learners, and a teacher to their own', async () => {
  state.caller = { id: 's', role: 'school', school_ids: ['s1'] };
  await ask([A, B, 'not-an-id']);
  expect(state.asked).toContainEqual(['portal_users', 'id', [A, B]]);
  expect(state.asked).toContainEqual(['portal_users', 'school_id', ['s1']]);
  state.asked = [];
  state.isolated = true;
  state.caller = { id: 't', role: 'teacher', school_ids: ['s1'] };
  await ask([A, B]);
  expect(state.asked).toContainEqual(['portal_users', 'id', [A]]);
});
