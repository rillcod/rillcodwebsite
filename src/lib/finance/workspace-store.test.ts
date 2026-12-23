import { describe, expect, it, vi } from 'vitest';
import { listWorkspaceRecords } from './workspace-store';
import { FINANCE_KINDS, parseWorkspaceKey } from './workspace-keys';

describe('finance reads from the shared workspace store', () => {
  it('asks only for finance kinds, so class lists never appear in finance', async () => {
    const q: any = { then: (ok: any) => Promise.resolve({ data: [], error: null }).then(ok) };
    for (const m of ['select', 'eq', 'in', 'order', 'range']) q[m] = vi.fn(() => q);
    await listWorkspaceRecords({ from: () => q } as any, 'school');
    expect(q.in).toHaveBeenCalledWith('kind', FINANCE_KINDS);
    expect(FINANCE_KINDS.some((k) => k.startsWith('class_'))).toBe(false);
  });

  it('does not accept a class key as a finance key', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(parseWorkspaceKey(`class:${id}:class_list_layout:parents`)).toBeNull();
  });
});
