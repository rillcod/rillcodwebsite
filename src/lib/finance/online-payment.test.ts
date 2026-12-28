import { beforeEach, describe, expect, it, vi } from 'vitest';

let list: any[] = [];
let key = '';
vi.mock('./record-payment', () => ({
  registerKey: (school: string, term: string) => `${school}:${term}`,
  changeRecord: async (_db: unknown, k: string, _who: unknown, change: (before: any[]) => any[]) => { key = k; list = change(list); return { ok: true, value: list }; },
}));
import { dropOnlinePayment, recordOnlinePayment } from './online-payment';

const meta = { payment_type: 'class_fee', term: '2025-3' };
const tx = { id: 't1', amount: 20000, school_id: 's', portal_user_id: 'l', transaction_reference: 'FEE-2025-3-AB', paid_at: '2026-10-05T10:00:00Z' };
const answer = (data: unknown) => { const q: any = new Proxy({}, { get: (_, k) => (k === 'maybeSingle' ? async () => ({ data, error: null }) : () => q) }); return { from: () => q }; };
const learner = answer({ id: 'l', full_name: 'Ada Obi', grade: 'Basic 4', section_class: null });

describe('a class fee paid online', () => {
  beforeEach(() => { list = []; });
  it('goes on the list of the term it was paid for, once, however often Paystack tells us', async () => {
    await recordOnlinePayment(learner, tx, meta);
    await recordOnlinePayment(learner, tx, meta);
    expect(key).toBe('s:2025-3');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ uid: 'online-t1', student_id: 'l', full_name: 'Ada Obi', amount: 20000, receipt_no: 'FEE-2025-3-AB', payment_date: '2026-10-05', via: 'online' });
  });
  it('stops when the payment does not say its term, so it is never put in the wrong one', async () => {
    await expect(recordOnlinePayment(learner, tx, { payment_type: 'class_fee' })).rejects.toThrow(/term/);
  });
  it('comes off again when it is refunded, and other payments stay', async () => {
    list = [{ uid: 'online-t1' }, { uid: 'paper' }];
    await dropOnlinePayment(answer({ school_id: 's', payment_gateway_response: { payment_type: 'billing_cycle' } }), 't1');
    expect(list).toHaveLength(2);
    await dropOnlinePayment(answer({ school_id: 's', payment_gateway_response: meta }), 't1');
    expect(list.map((r) => r.uid)).toEqual(['paper']);
  });
});
