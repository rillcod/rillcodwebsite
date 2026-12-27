import { describe, expect, it } from 'vitest';
import { gradesOf, placeLearner } from './place-learner';

const cls = (id: string, name: string, extra = {}) => ({ id, name, school_id: 's1', status: 'active', ...extra });
const classes = [
  cls('wide', 'Gabus High · Teen Dev · JSS 1-3'), cls('two', 'Gabus High · Teen Dev · JSS 2'),
  cls('basic', 'Gabus High · Young Innov · Basic 4-6'), cls('gone', 'Gabus High · Teen Dev · JSS 2', { status: 'completed' }),
  cls('else', 'Franej · Teen Dev · JSS 2', { school_id: 's2' }),
];
const at = (grade: string, teacherId?: string) => placeLearner(classes, { schoolId: 's1', grade, teacherId });

describe('placeLearner', () => {
  it('picks the closest class in the same school, and never a finished one', () => {
    expect(at('JSS 2').pick?.id).toBe('two');
    expect(at('JSS 1').pick?.id).toBe('wide');
    expect(at('Basic 5').pick?.id).toBe('basic');
    expect(at('JSS 2').fits.map((c) => c.id).sort()).toEqual(['two', 'wide']);
  });
  it('picks nothing when no class takes that grade, or none is given', () => {
    expect(at('SS 3').pick).toBeNull();
    expect(at('')).toMatchObject({ pick: null, fits: [] });
    expect(at('').others).toHaveLength(3);
  });
  it('knows which classes in school a class takes', () => {
    expect(gradesOf(classes[2])).toEqual(['Basic 4', 'Basic 5', 'Basic 6']);
    expect(gradesOf(classes[1])).toEqual(['JSS 2']);
    expect(gradesOf(null)).toEqual([]);
  });
});
