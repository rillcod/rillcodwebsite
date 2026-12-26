import { describe, expect, it } from 'vitest';
import { reconcileCourseWithClassSection } from './class-course';

const catalog = [
  { id: 'scratch', title: 'Creative Coding with Scratch', program_id: 'yi', is_active: true },
  { id: 'python', title: 'Python for Beginners', program_id: 'td', is_active: true },
  { id: 'apps', title: 'App Ideas & Prototyping', program_id: 'td', is_active: true },
];
const basic = { name: 'Gabus Basic · Young Innov · Basic 1', program_id: 'yi', current_course_id: 'scratch' };

describe('a result always knows its course', () => {
  it('takes the class’s course when none was sent', () => {
    for (const blank of [{ course_id: null, course_name: '' }, { course_id: null, course_name: null }, {}]) {
      expect(reconcileCourseWithClassSection(blank, basic.name, catalog, basic)).toMatchObject({ course_id: 'scratch', course_name: 'Creative Coding with Scratch' });
    }
  });
  it('gives a named course its id, and an id its name', () => {
    expect(reconcileCourseWithClassSection({ course_name: 'creative coding with scratch' }, basic.name, catalog, basic).course_id).toBe('scratch');
    expect(reconcileCourseWithClassSection({ course_id: 'apps', course_name: '' }, 'Quincy · Teen Dev · JSS 1-3', catalog, { name: 'Quincy · Teen Dev · JSS 1-3', program_id: 'td', current_course_id: 'python' })).toMatchObject({ course_id: 'apps', course_name: 'App Ideas & Prototyping' });
  });
  it('never guesses when the class does not say', () => {
    expect(reconcileCourseWithClassSection({ course_name: '' }, 'Robotics Club', catalog, { name: 'Holiday Club', program_id: null, current_course_id: null }).course_id ?? null).toBeNull();
  });
});
