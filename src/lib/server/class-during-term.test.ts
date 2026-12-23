import { describe, expect, it } from 'vitest';
import { classDuringTerm } from './class-during-term';
import { fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';

const db = (rosters: string[], classes: Array<{ id: string; name: string }>) => ({
  from: (table: string) => {
    const q: any = { select: () => q, eq: () => q,
      order: async () => ({ data: rosters.map((class_id) => ({ class_id })), error: null }),
      in: async () => ({ data: table === 'classes' ? classes : [], error: null }) };
    return q;
  },
});
const ask = { studentId: 's', termId: 't', sectionClass: 'JSS 2A', currentClassId: 'now' };
const classes = [{ id: 'old', name: 'JSS 2a' }, { id: 'now', name: 'JSS 3A' }];

describe('class for a late report', () => {
  it('uses that term’s class, not today’s', async () => {
    expect(await classDuringTerm(db(['old'], classes), ask)).toEqual({ classId: 'old' });
  });
  it('links nothing when the name matches no known class', async () => {
    expect(await classDuringTerm(db([], classes), ask)).toEqual({ classId: null });
  });
});

describe('reading many ids', () => {
  it('splits long lists, drops repeats and joins the answers', async () => {
    const sizes: number[] = [];
    const ids = Array.from({ length: 320 }, (_, i) => `id${i}`);
    const { data } = await fetchRowsByIds<string>([...ids, 'id0'], async (batch) => { sizes.push(batch.length); return { data: batch, error: null }; });
    expect(sizes).toEqual([150, 150, 20]);
    expect(data).toEqual(ids);
  });
  it('reports a failed part instead of returning half the people', async () => {
    let n = 0;
    const res = await fetchRowsByIds(['a', 'b'], async () => (n++ ? { data: null, error: { message: 'down' } } : { data: ['a'], error: null }), 1);
    expect(res).toEqual({ data: [], error: { message: 'down' } });
  });
});
