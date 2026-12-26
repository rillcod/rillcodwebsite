import { describe, expect, it } from 'vitest';
import { loadNeedsHelp, reasonsToHelp } from './needs-help';

const row = (status: string, needs_help = false) => ({ status, needs_help });

describe('who needs help', () => {
  it('never names a learner because nothing was recorded', () => {
    expect(reasonsToHelp({ register: [], marks: [], missingWork: 0 })).toEqual([]);
  });
  it('does not count one missed lesson, a late day or an excused day', () => {
    expect(reasonsToHelp({ register: [row('absent'), row('late'), row('present')], marks: [70], missingWork: 0 })).toEqual([]);
    expect(reasonsToHelp({ register: [row('excused'), row('excused'), row('present')], marks: [], missingWork: 0 })).toEqual([]);
  });
  it('says why, with the numbers', () => {
    expect(reasonsToHelp({ register: [row('absent'), row('absent', true), row('present')], marks: [20, 45], missingWork: 1 })).toEqual([
      'The teacher marked "needs help" in 1 lesson',
      'Missed 2 of the last 3 lessons',
      'Average mark 33% from 2 tests and tasks',
      '1 piece of work not handed in, though most of the class did',
    ]);
  });
});

/** Answers every read with the rows given for that table, and ignores the filters. */
const db = (tables: Record<string, any>) => ({
  from: (table: string) => {
    const answer = tables[table]?.error ? { data: null, error: tables[table].error } : { data: tables[table] ?? [], error: null };
    const chain: any = new Proxy({}, {
      get: (_, key) => key === 'then' ? (done: any, fail: any) => Promise.resolve(answer).then(done, fail) : key === 'range' ? undefined : () => chain,
    });
    return chain;
  },
}) as any;

describe('reading the records', () => {
  const tables = {
    portal_users: ['a', 'b', 'c'].map((id) => ({ id, full_name: id, class_id: 'c1' })),
    classes: [{ id: 'c1', name: 'JSS 1', status: 'active' }],
    assignments: [{ id: 'w', class_id: 'c1' }],
  };
  const sent = (id: string) => ({ portal_user_id: id, assignment_id: 'w', grade: null });

  it('counts missing work only when most of the class handed it in', async () => {
    const most = await loadNeedsHelp(db({ ...tables, assignment_submissions: [sent('a'), sent('b')] }));
    expect(most.learners.map((one) => [one.id, one.className])).toEqual([['c', 'JSS 1']]);
    expect(most.known).toBe(2);
    expect((await loadNeedsHelp(db({ ...tables, assignment_submissions: [sent('a')] }))).learners).toEqual([]);
    expect((await loadNeedsHelp(db({ ...tables, assignment_submissions: [sent('a'), sent('a'), sent('x')] }))).learners).toEqual([]);
  });
  it('leaves out a class that has finished', async () => {
    const done = await loadNeedsHelp(db({ ...tables, classes: [{ id: 'c1', name: 'JSS 1', status: 'completed' }], assignment_submissions: [sent('a'), sent('b')] }));
    expect(done).toEqual({ learners: [], known: 0, total: 0 });
  });
  it('stops when a record cannot be read', async () => {
    await expect(loadNeedsHelp(db({ ...tables, attendance: { error: { message: 'down' } } }))).rejects.toThrow('down');
  });
  it('shows nobody to someone with no class', async () => {
    expect(await loadNeedsHelp(db(tables), { classIds: [] })).toEqual({ learners: [], known: 0, total: 0 });
  });
});
