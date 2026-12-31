import { describe, expect, it } from 'vitest';
import { repointCrmContactIds } from '@/lib/crm/contact-book';
import { resolveParentCrmStatus } from '@/lib/crm/resolve-parent-stage';

type Row = Record<string, any>;

/** A small table store, enough for reads, updates and deletes by equal values. */
function store(tables: Record<string, Row[]>) {
  const from = (name: string) => {
    const tests: Array<(r: Row) => boolean> = [];
    let change: Row | null = null;
    let gone = false;
    const run = () => {
      const all = (tables[name] ??= []);
      const hit = all.filter((r) => tests.every((t) => t(r)));
      if (gone) tables[name] = all.filter((r) => !hit.includes(r));
      if (change) hit.forEach((r) => Object.assign(r, change));
      return hit;
    };
    const q: any = {
      select: () => q, not: () => q, limit: () => q,
      eq: (k: string, v: unknown) => { tests.push((r) => r[k] === v); return q; },
      ilike: (k: string, v: string) => { tests.push((r) => String(r[k] ?? '').endsWith(v.replace(/%/g, ''))); return q; },
      update: (v: Row) => { change = v; return q; },
      delete: () => { gone = true; return q; },
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (done: (v: unknown) => unknown) => { const data = run(); return Promise.resolve({ data, count: data.length, error: null }).then(done); },
    };
    return q;
  };
  return { from, tables } as any;
}

describe('one parent, one history', () => {
  it('moves the notes of the first form onto the account and leaves one stage', async () => {
    const db = store({
      crm_interactions: [{ id: 1, contact_id: 'card' }, { id: 2, contact_id: 'other' }],
      crm_pipeline: [
        { id: 1, contact_id: 'card', stage: 'prospect', pipeline_notes: 'Call after 4' },
        { id: 2, contact_id: 'account', stage: 'won', pipeline_notes: 'Pays monthly' },
      ],
    });
    await repointCrmContactIds(db, 'card', 'account');
    expect(db.tables.crm_interactions.map((r: Row) => r.contact_id)).toEqual(['account', 'other']);
    expect(db.tables.crm_pipeline).toHaveLength(1);
    expect(db.tables.crm_pipeline[0]).toMatchObject({ contact_id: 'account', stage: 'won', pipeline_notes: 'Pays monthly\nCall after 4' });
  });

  it('keeps two parents who share one phone apart', async () => {
    const parent = (id: string) => ({ id, full_name: id, role: 'parent', is_active: true, is_deleted: false, phone: '+2348030000001', email: null });
    const db = store({ portal_users: [parent('mother'), parent('father')], parent_student_links: [{ parent_id: 'father', student_id: 's' }] });
    expect(await resolveParentCrmStatus(db, { parentId: 'father', phone: '08030000001' })).toMatchObject({ portalParentId: 'father', pipelineStage: 'won' });
    expect(await resolveParentCrmStatus(db, { parentId: 'mother', phone: '08030000001' })).toMatchObject({ portalParentId: 'mother', pipelineStage: 'active' });
  });
});
