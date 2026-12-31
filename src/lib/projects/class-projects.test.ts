import { describe, expect, it } from 'vitest';
import { projectsOfClass } from './class-projects';

const project = (id: string, week: number | null, is_active: boolean) => ({ id, class_id: 'c', term_id: 't', title: `Project ${id}`, is_active, curriculum_week_number: week });

describe('the weekly projects of a class', () => {
  it('counts what is open, handed in and still to mark', () => {
    const now = projectsOfClass([project('a', 1, true), project('b', 2, false)], [
      { assignment_id: 'a', grade: 70, status: 'graded' }, { assignment_id: 'a', grade: null, status: 'submitted' }, { assignment_id: 'a', grade: null, status: 'draft' },
      { assignment_id: 'other', grade: 90, status: 'graded' },
    ]);
    expect(now).toMatchObject({ set: 2, open: 1, handedIn: 2, marked: 1, toMark: 1, next: { title: 'Project b', week: 2 } });
  });
  it('names the earliest one still waiting', () => {
    expect(projectsOfClass([project('z', null, false), project('c', 5, false), project('b', 3, false)], []).next?.week).toBe(3);
  });
  it('has nothing next when all are open, or none is written', () => {
    expect(projectsOfClass([project('a', 1, true)], []).next).toBeNull();
    expect(projectsOfClass([], [])).toMatchObject({ set: 0, open: 0, next: null });
  });
});
