import { describe, expect, it } from 'vitest';
import { buildClassPromotionPlan } from '@/lib/classes/class-promotion';
import { classEligibleForSessionTrack } from '@/lib/classes/promotion-due-intelligence';
import { mixedGrades, mixesLevels } from '@/lib/classes/naming';
import { bulkClassCoversGrade } from '@/lib/students/bulk-placement';

const cls = (id: string, name: string, stored: string | null = null, extra = {}) =>
  ({ id, name, school_id: 's1', program_id: 'teen', teacher_id: 't1', qa_grade_band: stored, ...extra }) as any;
const ai = cls('ai', 'Quincy · Teen Dev · Ai / Web Apps', 'JSS 1', { band_lvl: 'JSS', band_low: 1, band_high: 1 });
const learner = (id: string, grade: string | null) => ({ id, full_name: id, grade });
const plan = (sourceClass: any, others: any[], students: any[], extra = {}) => {
  const p = buildClassPromotionPlan({ sourceClass, students, schoolClasses: [sourceClass, ...others], programName: 'Teen Developers', ...extra });
  return { ...p, steps: p.moves.map((m) => [m.from_grade, m.to_grade, m.destination_class_id]) };
};

describe('classes that hold several levels', () => {
  it('reads every grade a name gives', () => {
    expect(mixedGrades('A · Teen Dev · JSS 1 - SS 3')).toEqual(['JSS 1', 'JSS 2', 'JSS 3', 'SS 1', 'SS 2', 'SS 3']);
    expect(mixedGrades('A · Young Innov · KG 3 & Basic 1 - 3')).toEqual(['Nursery 3', 'Basic 1', 'Basic 2', 'Basic 3']);
    expect(mixedGrades('A · Teen Dev · JSS 1-3')).toBeNull();
    expect(mixedGrades(ai.name)).toBeNull();
  });

  it('spots a stored range its learners do not fit, and leaves a clear name alone', () => {
    expect(mixesLevels(ai, ['JSS 1', 'SS 2'])).toBe(true);
    expect(mixesLevels(ai, ['JSS 1', null])).toBe(false);
    expect(mixesLevels(cls('x', 'A · Teen Dev · JSS 1-3', 'JSS 1-3'), ['SS 2'])).toBe(false);
  });

  it('moves each learner up from their own grade and keeps them in the AI class', () => {
    const p = plan(ai, [cls('j', 'Quincy · Teen Dev · JSS 1-3', 'JSS 1-3')], [learner('a', 'JSS 1'), learner('b', 'JSS 3'), learner('c', 'SS 2'), learner('d', 'SS 3'), learner('e', null)]);
    expect(p.steps).toEqual([['JSS 1', 'JSS 2', 'ai'], ['JSS 3', 'SS 1', 'ai'], ['SS 2', 'SS 3', 'ai'], ['SS 3', 'Graduate', ''], ['Unknown', '—', '']]);
    expect(p.blocked).toEqual([]);
  });

  it('still knows the class is mixed when only some learners are being moved', () => {
    const p = plan(ai, [], [learner('a', 'JSS 1')], { classGrades: ['JSS 1', 'SS 2'] });
    expect(p.steps).toEqual([['JSS 1', 'JSS 2', 'ai']]);
  });

  it('leaves a named mixed class only when the next grade is outside it', () => {
    const kg = cls('kg', 'A · Young Innov · KG 3 & Basic 1 - 3', 'KG 3');
    const p = plan(kg, [cls('b46', 'A · Young Innov · Basic 4-6', 'Basic 4-6')], [learner('a', 'Nursery 3'), learner('b', 'Basic 3')], { programName: 'Young Innovators' });
    expect(p.steps).toEqual([['Nursery 3', 'Basic 1', 'kg'], ['Basic 3', 'Basic 4', 'b46']]);
  });

  it('does not send other classes into an AI class when a class of the right grade exists', () => {
    const p = plan(cls('b6', 'Quincy · Teen Dev · Basic 6', 'Basic 6'), [ai, cls('j', 'Quincy · Teen Dev · JSS 1-3', 'JSS 1-3')], [learner('a', 'Basic 6')]);
    expect(p.steps[0][2]).toBe('j');
  });

  it('offers and counts mixed classes by the grades they really hold', () => {
    expect(bulkClassCoversGrade(cls('m', 'A · Teen Dev · JSS 1 - SS 3', 'JSS 1-3'), 'SS 2')).toBe(true);
    expect(classEligibleForSessionTrack('jss_to_ss', { ...ai, program_name: 'Teen Developers' })).toBe(true);
  });
});
