import { describe, expect, it } from 'vitest';
import { settle, type SettleChild } from './settle';

const room = (id: string, grade: string, extra = {}) => ({ id, name: `Gabus · Young Innov · ${grade}`, school_id: 's', teacher_id: 't', program_id: 'p', qa_grade_band: grade, status: 'active', ...extra }) as any;
const kids = (n: number, class_id: string, grade: string, extra: Partial<SettleChild> = {}): SettleChild[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${class_id}-${grade}-${i}`, class_id, grade, carried: true, ...extra }));

describe('children sit in the class for their grade', () => {
  it('sends children who moved up to the class of the same teacher, and gives a big grade its own', () => {
    const plan = settle([room('one', 'Basic 1'), room('three', 'Basic 3'), room('mix', 'Basic 1-3')],
      [...kids(30, 'one', 'Basic 1'), ...kids(39, 'one', 'Basic 2'), ...kids(24, 'one', 'Basic 3'), ...kids(4, 'mix', 'Basic 2', { carried: false })]);
    expect(plan.fills).toEqual([expect.objectContaining({ from: 'one', to: 'three', grade: 'Basic 3' })]);
    expect(plan.fills[0].ids).toHaveLength(24);
    expect(plan.splits).toHaveLength(1);
    expect(plan.splits[0]).toMatchObject({ grade: 'Basic 2', from: ['one', 'mix'] });
    expect(plan.splits[0].ids).toHaveLength(43);
  });
  it('lets a small grade share instead of asking for a class', () => {
    const plan = settle([room('one', 'Basic 1'), room('mix', 'Basic 1-3')], kids(6, 'one', 'Basic 2'));
    expect(plan.splits).toEqual([]);
    expect(plan.fills).toEqual([expect.objectContaining({ to: 'mix', grade: 'Basic 2' })]);
  });
  it('never touches a child put there this year, or sends one back where a person took them out', () => {
    expect(settle([room('one', 'Basic 1'), room('two', 'Basic 2')], kids(3, 'one', 'Basic 2', { carried: false })).fills).toEqual([]);
    expect(settle([room('one', 'Basic 1'), room('two', 'Basic 2')], kids(3, 'one', 'Basic 2', { not_in: new Set(['two']) })).fills).toEqual([]);
  });
  it('never crosses to another teacher and never guesses between two classes', () => {
    expect(settle([room('one', 'Basic 1'), room('two', 'Basic 2', { teacher_id: 'other' })], kids(20, 'one', 'Basic 2'))).toEqual({ fills: [], splits: [] });
    expect(settle([room('one', 'Basic 1'), room('a', 'Basic 2'), room('b', 'Basic 2')], kids(3, 'one', 'Basic 2')).fills).toEqual([]);
  });
  it('leaves a class for everybody alone, and a shared class that one grade already fills', () => {
    expect(settle([room('ai', 'Ai / Web Apps')], kids(23, 'ai', 'JSS 1'))).toEqual({ fills: [], splits: [] });
    expect(settle([room('all', 'Basic 1-6')], kids(38, 'all', 'Basic 1'))).toEqual({ fills: [], splits: [] });
    expect(settle([room('all', 'JSS 1-3')], [...kids(19, 'all', 'JSS 1'), ...kids(8, 'all', 'JSS 2')]).splits).toHaveLength(1);
  });
});
