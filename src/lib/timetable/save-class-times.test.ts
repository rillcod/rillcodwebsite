import { beforeEach, describe, expect, it } from 'vitest';
import { saveClassTimes } from './save-class-times';

type Row = Record<string, any>;
let tables: Record<string, Row[]>;
let made = 0;

/** Just enough of the database for these writes. */
const db = {
  from(table: string) {
    let rows = (tables[table] ??= []);
    let act: 'read' | 'update' | 'delete' = 'read', patch: Row = {}, one = false, added: Row[] | null = null;
    const q: any = {
      select: () => q, order: () => q, limit: (n: number) => { rows = rows.slice(0, n); return q; }, single: () => { one = true; return q; },
      eq: (k: string, v: any) => { if (!k.includes('.')) rows = rows.filter((r) => r[k] === v); return q; },
      is: (k: string, v: any) => { rows = rows.filter((r) => (r[k] ?? null) === v); return q; },
      not: (k: string) => { rows = rows.filter((r) => r[k] != null); return q; },
      gte: (k: string, v: any) => { rows = rows.filter((r) => r[k] >= v); return q; },
      in: (k: string, v: any[]) => { rows = rows.filter((r) => v.includes(r[k])); return q; },
      update: (p: Row) => { act = 'update'; patch = p; return q; }, delete: () => { act = 'delete'; return q; },
      insert: (value: Row | Row[]) => { added = [value].flat().map((r) => ({ id: `n${++made}`, ...r })); tables[table].push(...added); return q; },
      then: (done: any) => {
        if (act === 'update') rows.forEach((r) => Object.assign(r, patch));
        if (act === 'delete') tables[table] = tables[table].filter((r) => !rows.includes(r));
        const out = added ?? rows;
        return Promise.resolve({ data: one ? out[0] : out, error: null }).then(done);
      },
    };
    return q;
  },
};
const klass = { id: 'c1', name: 'Test · Young Innov · Basic 4-6', school_id: 's1' };
const mon = { day: 'Monday', start: '09:00', end: '10:00' };
const times = () => tables.timetable_slots.map((s) => `${s.day_of_week} ${s.start_time}-${s.end_time}`).sort();

describe('saving when a class meets', () => {
  beforeEach(() => { tables = { timetables: [], timetable_slots: [], class_sessions: [], classes: [{ ...klass, status: 'active', schedule: null }] }; });

  it('keeps one list for a school and writes the class page in words', async () => {
    await saveClassTimes(db, klass, [mon, { ...mon, day: 'Friday' }], 'me');
    await saveClassTimes(db, klass, [mon, { ...mon, day: 'Friday' }], 'me');
    expect(tables.timetables).toHaveLength(1);
    expect(times()).toEqual(['Friday 09:00-10:00', 'Monday 09:00-10:00']);
    expect(tables.classes[0].schedule).toBe('Monday and Friday, 9:00am to 10:00am');
  });
  it('changes only what changed', async () => {
    await saveClassTimes(db, klass, [mon, { ...mon, day: 'Friday' }], 'me');
    const monday = tables.timetable_slots.find((s) => s.day_of_week === 'Monday')!.id;
    await saveClassTimes(db, klass, [{ ...mon, end: '11:00' }], 'me');
    expect(times()).toEqual(['Monday 09:00-11:00']);
    expect(tables.timetable_slots[0].id).toBe(monday);
    await saveClassTimes(db, klass, [], 'me');
    expect(times()).toEqual([]);
    expect(tables.classes[0].schedule).toBeNull();
  });
  it('removes empty registers of an old time and keeps any a person used', async () => {
    await saveClassTimes(db, klass, [mon], 'me');
    const auto = { class_id: 'c1', status: 'scheduled', start_time: '09:00:00', title: 'Young Innov', topic: null, description: null, attendance: [{ count: 0 }] };
    tables.class_sessions = [
      { ...auto, id: 'empty', session_date: '2099-01-05' }, { ...auto, id: 'marked', session_date: '2099-01-12', attendance: [{ count: 5 }] },
      { ...auto, id: 'typed', session_date: '2099-01-19', topic: 'Loops' }, { ...auto, id: 'other-day', session_date: '2099-01-06' }, { ...auto, id: 'past', session_date: '2020-01-06' },
    ];
    await saveClassTimes(db, klass, [{ ...mon, day: 'Tuesday' }], 'me');
    expect(tables.class_sessions.map((s) => s.id)).toEqual(['marked', 'typed', 'other-day', 'past']);
  });
});
