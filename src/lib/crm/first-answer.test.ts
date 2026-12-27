import { describe, expect, it } from 'vitest';
import { addAlsoSaid, addChild, fillBlanks } from './first-answer';
import { upsertBookParent } from './contact-book';

/** A small contact book that refuses a repeated email or phone, like the real one. */
function book(rows: any[]) {
  let next = 1;
  const from = () => {
    const tests: Array<(r: any) => boolean> = [];
    let act: null | (() => any) = null;
    const taken = (r: any, id?: string) => rows.some((o) => o.id !== id && ((r.email && o.email === r.email) || (r.phone && o.phone === r.phone)));
    const run = () => act ? act() : { data: rows.filter((r) => tests.every((t) => t(r))), error: null };
    const q: any = {
      select: () => q, order: () => q, limit: () => q,
      eq: (k: string, v: any) => { tests.push((r) => r[k] === v); return q; },
      in: (k: string, v: any[]) => { tests.push((r) => v.includes(r[k])); return q; },
      ilike: (k: string, v: string) => { tests.push((r) => String(r[k] ?? '').endsWith(v.replace(/%/g, ''))); return q; },
      update: (patch: any) => { act = () => { const r = rows.find((o) => tests.every((t) => t(o))); if (taken(patch, r.id)) return { data: null, error: { code: '23505', message: 'taken' } }; Object.assign(r, JSON.parse(JSON.stringify(patch))); return { data: [r], error: null }; }; return q; },
      insert: (row: any) => { act = () => { if (taken(row)) return { data: null, error: { code: '23505', message: 'taken' } }; const r = { id: `n${next++}`, ...row }; rows.push(r); return { data: r, error: null }; }; return q; },
      single: () => q, then: (ok: any, no: any) => Promise.resolve(run()).then(ok, no),
    };
    return q;
  };
  return { from } as any;
}

describe('the first answer stays', () => {
  it('fills what is empty and keeps a different answer beside it', () => {
    expect(fillBlanks({ full_name: 'Parent/Guardian', phone: '1', school: '' }, { full_name: 'Mrs Obi', phone: '2', school: 'Regila', email: null }))
      .toEqual({ fill: { full_name: 'Mrs Obi', school: 'Regila' }, differs: { phone: '2' } });
    const once = addAlsoSaid(null, { phone: '2' }, 'now');
    expect(addAlsoSaid(once, { phone: '2' }, 'later')).toHaveLength(1);
  });

  it('keeps one entry for a child whose name was written two ways, and never joins a brother', () => {
    const list = addChild([{ name: 'Ada Obi', age: '9' }], { name: 'Ada Grace Obi', age: '10', learner_id: 'L1' });
    expect(list).toEqual([{ name: 'Ada Obi', age: '9', learner_id: 'L1' }]);
    expect(addChild(list, { name: 'Emeka Obi', learner_id: 'L2' })).toHaveLength(2);
  });

  it('saves one contact through several ways in, without replacing anything', async () => {
    const rows: any[] = [];
    const db = book(rows);
    const first = await upsertBookParent(db, { fullName: 'Mrs Obi', phone: '08031234567', childEntry: { name: 'Ada Obi' }, source: 'form_capture' });
    const second = await upsertBookParent(db, { fullName: 'Ngozi Obi', phone: '+2348031234567', email: 'Mum@x.test', schoolName: 'Regila', childEntry: { name: 'Ada Obi', learner_id: 'L1' }, source: 'consent_form' });
    expect(second).toBe(first);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ full_name: 'Mrs Obi', email: 'mum@x.test', school_name: 'Regila', source: 'consent_form', metadata: { children: [{ name: 'Ada Obi', learner_id: 'L1' }], also_said: [{ field: 'full_name', value: 'Ngozi Obi' }] } });
  });

  it('does not lose an answer when its email already belongs to another record', async () => {
    const rows: any[] = [
      { id: 'a', user_id: 'u1', full_name: 'Mrs Obi', email: null, phone: '2348031234567', role: 'parent', metadata: {} },
      { id: 'b', user_id: null, full_name: 'Mrs Obi', email: 'mum@x.test', phone: null, role: 'external', metadata: {} },
    ];
    await upsertBookParent(book(rows), { fullName: 'Mrs Obi', email: 'mum@x.test', phone: '08031234567', userId: 'u1', schoolName: 'Regila' });
    expect(rows[0]).toMatchObject({ email: null, school_name: 'Regila', metadata: { also_said: [{ field: 'email', value: 'mum@x.test' }] } });
  });

  it('gives a second parent on the same phone their own record', async () => {
    const rows: any[] = [{ id: 'a', user_id: 'mum', full_name: 'Mrs Obi', email: 'mum@x.test', phone: '2348031234567', role: 'parent', metadata: {} }];
    const id = await upsertBookParent(book(rows), { fullName: 'Mr Obi', email: 'dad@x.test', phone: '08031234567', userId: 'dad' });
    expect(id).not.toBe('a');
    expect(rows[1]).toMatchObject({ user_id: 'dad', email: 'dad@x.test', phone: null, metadata: { shares_phone: '2348031234567' } });
    expect(rows[0].full_name).toBe('Mrs Obi');
  });
});
