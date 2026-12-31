import { beforeEach, describe, expect, it, vi } from 'vitest';

const KID = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222';
const state = vi.hoisted(() => ({ done: [] as any[], guard: {} as any }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const chain: any = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: null, error: null }) };
      chain.upsert = async (row: any) => { state.done.push([table, 'upsert', row]); return { error: null }; };
      chain.delete = () => { state.done.push([table, 'delete']); return { eq: async () => ({ error: null }) }; };
      return chain;
    },
  }),
}));
vi.mock('@/lib/parents/access', () => ({ requireActiveParent: async () => state.guard }));
vi.mock('@/lib/parents/links', () => ({ getParentLinkScope: async () => ({ studentIds: [], studentUserIds: [KID] }) }));
vi.mock('@/lib/portfolio/made', async (real) => ({ ...(await real<object>()), madeBy: async () => [] }));
import { firstName, withoutSurname } from '@/lib/portfolio/made';
import { DELETE, GET, POST } from './route';

const post = (body: unknown) => POST({ json: async () => body } as any);
const at = (child: string) => ({ nextUrl: new URL(`http://x/?child=${child}`) }) as any;
beforeEach(() => { state.done = []; state.guard = { ok: true, profile: { id: 'parent', email: null } }; });

describe('sharing a child’s work', () => {
  it('needs the parent to say yes', async () => {
    expect((await post({ child: KID })).status).toBe(400);
    expect(state.done).toEqual([]);
    expect((await post({ child: KID, agreed: true })).status).toBe(200);
    expect(state.done[0]).toEqual(['portfolio_shares', 'upsert', expect.objectContaining({ student_id: KID, agreed_by: 'parent' })]);
  });
  it('is refused to everyone but a parent, and for another family’s child', async () => {
    expect((await post({ child: OTHER, agreed: true })).status).toBe(403);
    expect((await GET(at(OTHER))).status).toBe(403);
    state.guard = { ok: false, code: 'parent_required', error: 'x', status: 403 };
    expect((await post({ child: KID, agreed: true })).status).toBe(403);
    expect((await DELETE(at(KID))).status).toBe(403);
    expect(state.done).toEqual([]);
  });
  it('closes when the parent says so', async () => {
    expect((await DELETE(at(KID))).status).toBe(200);
    expect(state.done).toEqual([['portfolio_shares', 'delete']]);
  });
  it('shows a visitor the first name only', () => {
    expect(firstName('Testa Learner')).toBe('Testa');
    expect(withoutSurname('Testa Learner’s birds', 'Testa Learner')).toBe('Testa’s birds');
    expect(withoutSurname('Learners at work', 'Testa Learner')).toBe('Learners at work');
  });
});
