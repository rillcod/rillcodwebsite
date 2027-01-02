import { beforeEach, describe, expect, it, vi } from 'vitest';

const rows = vi.hoisted(() => ({ now: [] as any[] }));
vi.mock('@/lib/summer-school/admin', () => ({ getSummerSchoolAdminClient: () => ({ from: () => {
  const q: any = { then: (ok: any) => Promise.resolve({ data: rows.now, error: null }).then(ok) };
  for (const k of ['select', 'contains', 'order', 'limit']) q[k] = () => q;
  return q;
} }) }));
import { computeBalanceSnapshot } from './balance-prospect';

const tried = (amount: number, total: number, payment_status: string) => ({ amount, payment_status, payment_gateway_response: { total_tuition: total } });
const owes = async () => (await computeBalanceSnapshot({ id: 'x', preferred_schedule: 'Online', notes: null })).balanceDue;

describe('the price a family agreed to', () => {
  beforeEach(() => { rows.now = []; });
  it('is the one they paid on, not one they looked at and left', async () => {
    rows.now = [tried(25_000, 50_000, 'failed'), tried(45_000, 45_000, 'completed')];
    expect(await owes()).toBe(0);
    rows.now = [tried(45_000, 45_000, 'failed'), tried(25_000, 50_000, 'completed')];
    expect(await owes()).toBe(25_000);
    rows.now.push(tried(25_000, 50_000, 'completed'));
    expect(await owes()).toBe(0);
  });
  it('is their latest try while nothing is paid', async () => {
    rows.now = [tried(45_000, 45_000, 'failed'), tried(25_000, 50_000, 'pending')];
    expect(await owes()).toBe(50_000);
  });
});
