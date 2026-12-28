import { describe, expect, it } from 'vitest';
import { projectMark } from './project-mark';

describe('project mark', () => {
  it('says nothing when nothing was marked and no team step was due', () => {
    expect(projectMark({ marked: [] })).toBeNull();
    expect(projectMark({ marked: [], team: { done: ['idea'], due: [] } })).toBeNull();
  });
  it('uses the marks a teacher gave and the team steps that were due', () => {
    expect(projectMark({ marked: [80] })).toEqual({ mark: 80, words: 'Marked project: 80%' });
    expect(projectMark({ marked: [], team: { done: ['idea', 'plan', 'first'], due: ['idea', 'plan', 'first', 'test'] } })).toEqual({ mark: 75, words: 'Team finished 3 of 4 steps' });
    expect(projectMark({ marked: [60, 80], team: { done: ['idea'], due: ['idea'] } })).toEqual({ mark: 85, words: '2 marked projects: 70%. Team finished 1 of 1 step' });
  });
  it('never gives more than full marks for steps finished early', () => {
    expect(projectMark({ marked: [], team: { done: ['idea', 'plan'], due: ['idea'] } })?.mark).toBe(100);
  });
});
