import { describe, expect, it } from 'vitest';
import { fillFromKnown, isNearName, type KnownLearner } from './fill-from-known';

const row = (student_name: string, class_label = '', academic_year = '2026') => ({ uid: student_name, student_name, class_label, academic_year }) as Parameters<typeof fillFromKnown>[0][number];
const known = (id: string | null, name: string, class_label = 'Basic 2', year = '2026'): KnownLearner => ({ id, name, class_label, year });

describe('filling an import from what the school already has', () => {
  it('joins the learner and fills the class, whatever order the names are in', () => {
    const out = fillFromKnown([row('OBI Ada')], [known('p1', 'Ada Obi')]);
    expect(out.rows[0]).toMatchObject({ student_name: 'OBI Ada', student_id: 'p1', on_system: true, class_label: 'Basic 2' });
    expect(out).toMatchObject({ linked: 1, classes: 1 });
  });
  it('never replaces a class on the paper or copies one from another session', () => {
    expect(fillFromKnown([row('Ada Obi', 'Basic 3')], [known('p1', 'Ada Obi')]).rows[0].class_label).toBe('Basic 3');
    expect(fillFromKnown([row('Ada Obi')], [known('p1', 'Ada Obi', 'Basic 1', '2025')]).rows[0].class_label).toBe('');
  });
  it('does not choose between two learners with one name', () => {
    const out = fillFromKnown([row('Ada Obi')], [known('p1', 'Ada Obi', 'Basic 2'), known('p2', 'Ada Obi', 'JSS 1')]).rows[0];
    expect(out.student_id).toBeUndefined();
    expect(out.class_label).toBe('');
  });
  it('asks about a nearly equal name and changes nothing by itself', () => {
    const out = fillFromKnown([row('Chidi Okonkwu')], [known('p3', 'Chidi Okonkwo')]).rows[0];
    expect(out).toMatchObject({ student_name: 'Chidi Okonkwu', near: { id: 'p3', name: 'Chidi Okonkwo', class_label: 'Basic 2' } });
    expect(out.student_id).toBeUndefined();
  });
  it('does not mix up brothers and sisters who are both on the paper', () => {
    const out = fillFromKnown([row('Grace Okoro'), row('Gracie Okoro')], [known('a', 'Grace Okoro')]);
    expect(out.rows[1].near).toBeUndefined();
  });
  it('knows a slip from a different name', () => {
    expect(isNearName('ada obi', 'ada grace obi')).toBe(true);
    expect(isNearName('ada obi', 'ida obi')).toBe(false);
    expect(isNearName('emmanuel osa', 'emanuel osa')).toBe(true);
    expect(isNearName('david osa', 'daniel osa')).toBe(false);
  });
});
