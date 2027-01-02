import { describe, expect, it } from 'vitest';
import { byTerm, countWeek, loadLastSeen, loadWhoAdded } from './week';

const now = Date.parse('2026-12-28T12:00:00Z');

describe('the last seven days', () => {
  it('counts each thing once, beside the week before, and says who did it', () => {
    const fact = countWeek('written', 'Results written', [
      { at: '2026-12-27T09:00:00Z', id: 'a', by: 't1' }, { at: '2026-12-26T09:00:00Z', id: 'a', by: 't1' },
      { at: '2026-12-25T09:00:00Z', id: 'b', by: 't2' }, { at: '2026-12-24T09:00:00Z', id: 'c', by: 't1' },
      { at: '2026-12-17T09:00:00Z', id: 'd', by: 't2' }, { at: '2026-11-01T09:00:00Z', id: 'e', by: 't2' }, { at: null, id: 'f' },
    ], new Map([['t1', 'Amaka'], ['t2', 'Zoe']]), now);
    expect(fact).toEqual({ key: 'written', label: 'Results written', now: 3, before: 1, who: [{ name: 'Amaka', n: 2 }, { name: 'Zoe', n: 1 }] });
  });

  it('says in which schools, when that is known', () => {
    const fact = countWeek('joined', 'New learners added', [{ at: '2026-12-27T09:00:00Z', id: 'a', by: 't1', place: 'Hill' }, { at: '2026-12-27T09:00:00Z', id: 'b', by: 't1', place: 'Vale' }, { at: '2026-12-27T09:00:00Z', id: 'c', by: 't1', place: 'Vale' }, { at: '2026-12-27T09:00:00Z', id: 'd' }], new Map([['t1', 'Amaka']]), now, true);
    expect(fact.who).toEqual([{ name: 'Amaka', n: 3, at: [{ name: 'Vale', n: 2 }, { name: 'Hill', n: 1 }] }]);
    expect(fact.now).toBe(4);
  });

  it('reads who added a learner from the list first, and from the class register after', async () => {
    const rows: Record<string, unknown[]> = {
      registration_batches: [{ id: 'list', created_by: 'glo' }],
      registration_results: [{ id: 1, batch_id: 'list', email: 'TESTA@x.test', status: 'created' }, { id: 2, batch_id: 'list', email: 'old@x.test', status: 'updated' }],
      class_term_rosters: [{ student_id: 'b', created_by: 'amy' }, { student_id: 'a', created_by: 'amy' }],
    };
    const db = { from: (table: string) => { const q: any = { then: (done: any) => Promise.resolve({ data: rows[table], error: null }).then(done) }; for (const k of ['select', 'gte', 'not', 'in', 'order', 'range']) q[k] = () => q; return q; } };
    const who = await loadWhoAdded(db, [{ id: 'a', email: 'testa@x.test' }, { id: 'b', email: 'b@x.test' }, { id: 'c', email: 'old@x.test' }], '2026-12-14');
    expect([...who]).toEqual([['a', 'glo'], ['b', 'amy']]);
  });

  it('never mixes an earlier term into this one', () => {
    const split = byTerm([{ id: 1, term_id: 'now' }, { id: 2, term_id: 'old' }, { id: 3, term_id: null }], 'now');
    expect([split.current.map((r) => r.id), split.older.map((r) => r.id)]).toEqual([[1, 3], [2]]);
  });

  it('believes the later of a visit and a login, and keeps the visit when the login cannot be read', async () => {
    const logins: Record<string, unknown> = { a: { data: { user: { last_sign_in_at: '2026-07-19T08:00:00Z' } } }, b: { data: { user: { last_sign_in_at: '2026-11-24T08:00:00Z' } } } };
    const db = { auth: { admin: { getUserById: (id: string) => (logins[id] ? Promise.resolve(logins[id]) : Promise.reject(new Error('down'))) } } };
    const seen = await loadLastSeen(db, [{ id: 'a', last_login: '2026-03-19T08:00:00Z' }, { id: 'b', last_login: '2026-12-15T08:00:00Z' }, { id: 'c', last_login: '2026-12-01T08:00:00Z' }]);
    expect([...seen.values()]).toEqual(['2026-07-19T08:00:00Z', '2026-12-15T08:00:00Z', '2026-12-01T08:00:00Z']);
  });
});
