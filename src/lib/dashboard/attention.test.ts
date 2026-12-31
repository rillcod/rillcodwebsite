import { describe, expect, it } from 'vitest';
import { claimsWaiting, loadAttention } from './attention';

const claim = (uid: string, more = {}) => ({ uid, term: '2026/2027|1', learner: 'l1', amount: 5000, receipt: '1', date: '2026-12-01', photo: null, on: '2026-12-01', ...more });

/** Answers each table with its rows. A table in `broken` cannot be read. */
function fakeDb(tables: Record<string, any[]>, broken: string[] = []) {
  return { from(table: string) {
    let kind = '';
    const answer = () => (broken.includes(table) ? { data: null, error: { message: 'down' } } : { data: (tables[table] ?? []).filter((r) => !kind || r.kind === kind), error: null });
    const q: any = new Proxy({}, { get: (_, key) => key === 'then' ? (ok: any, no: any) => Promise.resolve(answer()).then(ok, no) : (...args: any[]) => { if (key === 'eq' && args[0] === 'kind') kind = args[1]; return q; } });
    return q;
  } };
}

describe('what waits for the office', () => {
  it('says nothing is waiting only when everything was read', async () => {
    expect(await loadAttention(fakeDb({}))).toEqual({ waiting: [], unread: [] });
    const down = await loadAttention(fakeDb({}, ['communication_cases']));
    expect(down.unread).toEqual(['help requests']);
  });
  it('names people, and keeps a late school invoice apart from a payment to check', async () => {
    const { waiting } = await loadAttention(fakeDb({
      invoices: [{ id: 'i', schools: { name: 'Hill School' } }],
      schools: [{ id: 's', name: 'New School' }],
      communication_cases: [{ id: 'c', requester_name: 'Ada Obi' }],
      feedback: [{ id: 'f', status: 'new', portal_users: { full_name: 'Bola Ade' } }, { id: 'g', status: 'resolved', portal_users: null }],
    }));
    expect(waiting.map((w) => [w.key, w.count, w.names])).toEqual([['invoices', 1, ['Hill School']], ['approvals', 1, ['New School']], ['cases', 1, ['Ada Obi']], ['feedback', 1, ['Bola Ade']]]);
    expect(waiting[0].says).toBe('1 school invoice past the pay-by day');
  });
  it('counts a family who says they paid until it is agreed or refused', () => {
    const pricing = [{ school_id: 's', payload: { claims: [claim('a'), claim('b', { no: { name: 'x' } }), claim('c')] } }];
    expect(claimsWaiting(pricing, [{ school_id: 's', payload: [{ uid: 'c' }] }])).toEqual([{ school: 's', terms: ['2026/2027|1'], count: 1 }]);
    expect(claimsWaiting(pricing, [{ school_id: 's', payload: [{ uid: 'a' }, { uid: 'c' }] }])).toEqual([]);
  });
});
