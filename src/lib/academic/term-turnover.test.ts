import { describe, expect, it } from 'vitest';
import { mergePlanWithRelease } from './plan-from-release';
import { contentForPart, courseHasPart } from './course-part';
import { classesToMove, moveClassesToOpenTerm, readyForTermPlan } from './term-turnover';
import type { TurnoverTerm } from './school-terms';

const term = (id: string, academic_year: string, term_number: number, start_date: string, end_date: string): TurnoverTerm =>
  ({ id, academic_year, term_number, term_label: ['First', 'Second', 'Third'][term_number - 1] + ' Term', start_date, end_date });
const TERMS = [
  term('old3', '2025/2026', 3, '2026-04-30', '2026-08-05'), term('t1', '2026/2027', 1, '2026-09-01', '2026-12-20'),
  term('t2', '2026/2027', 2, '2027-01-08', '2027-04-15'), term('n1', '2027/2028', 1, '2027-09-01', '2027-12-20'),
];
const cls = (id: string, term_id: string | null, more = {}) => ({ id, term_id, status: 'active', enrollmentType: 'school', ...more });
const topics = (...names: string[]) => names.map((topic, i) => ({ week: i + 1, topic }));
const FIRST_ONLY = { terms: [{ term: 1, weeks: topics('Sprites', 'Loops') }] };
const BOTH = { terms: [...FIRST_ONLY.terms, { term: 2, weeks: topics('Games') }] };

describe('when a new term opens', () => {
  it('takes every open class of the same school year with it, on the day and not before', () => {
    const classes = [cls('a', 't1'), cls('b', 't1', { status: 'scheduled' }), cls('c', 't2')];
    expect(classesToMove(classes, TERMS, '2026-12-24').ids).toEqual([]);
    expect(classesToMove(classes, TERMS, '2027-01-07').ids).toEqual([]);
    expect(classesToMove(classes, TERMS, '2027-01-08')).toMatchObject({ term: { id: 't2' }, ids: ['a', 'b'] });
  });
  it('leaves closed classes, holiday programmes and last year alone', () => {
    const classes = [cls('a', 't1', { status: 'completed' }), cls('b', 't1', { enrollmentType: 'special' }), cls('c', 'old3'), cls('d', null)];
    expect(classesToMove(classes, TERMS, '2027-01-10').ids).toEqual([]);
  });
  it('never moves a class into a new school year: that is promotion', () => {
    expect(classesToMove([cls('a', 't2')], TERMS, '2027-09-05').ids).toEqual([]);
  });
  it('says so when the move could not be saved', async () => {
    const rows: Record<string, unknown[]> = { academic_terms: TERMS, classes: [{ id: 'a', status: 'active', term_id: 't1', academic_offerings: { enrollment_type: 'school' } }] };
    const db = (error: unknown) => ({
      rpc: async () => ({ error: null }),
      from: (table: string) => ({
        select: () => Object.assign(Promise.resolve({ data: rows[table], error: null }), { not: async () => ({ data: rows[table], error: null }) }),
        update: () => ({ in: async () => ({ error }) }),
      }),
    });
    await expect(moveClassesToOpenTerm(db(null) as any, '2027-01-08')).resolves.toEqual({ termLabel: 'Second Term', moved: 1 });
    await expect(moveClassesToOpenTerm(db({ message: 'no' }) as any, '2027-01-08')).rejects.toThrow('Classes could not be moved to Second Term: no');
  });
});

describe('making the new term plan', () => {
  const calls: string[] = [];
  const db = { from: () => { throw new Error('not read'); }, rpc: async (name: string) => { calls.push(name); return { error: null }; } } as any;
  const ask = { classId: 'a', termId: 't2', termStart: '2027-01-08', periodStart: '2026-09-01', enrollmentType: 'school', actorId: null };

  it('does not teach Part 1 twice when Part 2 was never released', async () => {
    calls.length = 0;
    expect(await readyForTermPlan(db, { ...ask, content: FIRST_ONLY, place: { part: 2, begun: true } })).toContain('has no Part 2 yet');
    expect(calls).toEqual([]);
  });
  it('lets a class that is only starting begin at the beginning', async () => {
    expect(await readyForTermPlan(db, { ...ask, content: FIRST_ONLY, place: { part: 1, begun: false } })).toBeNull();
  });
  it('gives the class the new term period, or the database refuses its plan as a copy', async () => {
    calls.length = 0;
    expect(await readyForTermPlan(db, { ...ask, content: BOTH, place: { part: 2, begun: true } })).toBeNull();
    expect(calls).toEqual(['ensure_class_academic_pathway']);
    calls.length = 0;
    await readyForTermPlan(db, { ...ask, periodStart: '2027-01-08', content: BOTH, place: { part: 1, begun: false } });
    expect(calls).toEqual([]);
  });
  it('knows which parts a course covers', () => {
    expect(courseHasPart(BOTH, 2)).toBe(true);
    expect(courseHasPart(FIRST_ONLY, 2)).toBe(false);
    expect(courseHasPart({ weeks: topics('Flat') }, 2)).toBe(true);
    expect(courseHasPart(null, 2)).toBe(false);
  });
  it('puts one part in a class plan, never the whole year', () => {
    expect(contentForPart(BOTH, 2).terms).toEqual([BOTH.terms[1]]);
    expect(contentForPart(BOTH, 3).terms).toEqual([BOTH.terms[0]]);
    expect(contentForPart(BOTH, null)).toBe(BOTH);
  });
  it('keeps the topics a plan has when an edition holds nothing for its term', () => {
    const mine = { weeks: topics('Games', 'My own topic') };
    expect(mergePlanWithRelease({ existingPlanData: mine, releaseContent: FIRST_ONLY, termLabel: 'Term 2' })).toBe(mine);
    expect(mergePlanWithRelease({ existingPlanData: mine, releaseContent: BOTH, termLabel: 'Term 2' })?.weeks).toEqual(topics('Games'));
  });
});
