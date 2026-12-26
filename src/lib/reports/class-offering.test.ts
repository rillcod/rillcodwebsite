import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { carryClassOffering, offeringOfClass } from './class-offering';

const db = (row: unknown) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }) }) });

describe('a result follows the programme of its class', () => {
  it('takes the link the class has now', async () => {
    expect(await offeringOfClass(db({ academic_offering_id: 'teen-dev', offering_period_id: 'p1' }), 'c1')).toEqual({ academic_offering_id: 'teen-dev', offering_period_id: 'p1' });
  });
  it('changes nothing when there is no class or the class has no link', async () => {
    expect(await offeringOfClass(db(null), null)).toEqual({});
    expect(await offeringOfClass(db({ academic_offering_id: null }), 'c1')).toEqual({});
  });
  it('is part of every save of an existing result', () => {
    const route = readFileSync('src/app/api/progress-reports/route.ts', 'utf8');
    expect(route.indexOf('offeringOfClass(admin, updatePayload.class_id)')).toBeGreaterThan(0);
    expect(route.indexOf('offeringOfClass(admin, updatePayload.class_id)')).toBeLessThan(route.indexOf('.update(updatePayload)'));
  });
  it('moves only this term, and never a published result, when the class changes programme', async () => {
    const calls: Array<{ table: string; filters: string[] }> = [];
    const fake = { from: (table: string) => table === 'classes'
      ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { term_id: 't1', academic_offering_id: 'new', offering_period_id: 'p' } }) }) }) }
      : { update: () => {
        const call = { table, filters: [] as string[] }; calls.push(call);
        const q: any = { eq: (k: string, v: unknown) => { call.filters.push(`${k}=${v}`); return q; }, neq: (k: string, v: unknown) => { call.filters.push(`${k}!=${v}`); return q; }, then: (done: any) => done({ error: null }) };
        return q;
      } } };
    expect(await carryClassOffering(fake, 'c1')).toEqual([]);
    expect(calls).toHaveLength(5);
    for (const call of calls) expect(call.filters).toEqual(expect.arrayContaining(['class_id=c1', 'term_id=t1', 'academic_offering_id!=new']));
    expect(calls.find((call) => call.table === 'student_progress_reports')!.filters).toContain('is_published=false');
  });
});
