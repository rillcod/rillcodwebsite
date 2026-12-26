import { describe, expect, it } from 'vitest';
import { lessonSteps, stepsProgress } from './lesson-steps';

const steps = (...types: string[]) => lessonSteps(types.map((type) => ({ type })));

describe('a lesson in small steps', () => {
  it('shows a picture or a line of talk with the thing it leads to', () => {
    expect(steps('illustration', 'code', 'quote', 'quiz', 'activity')).toEqual([[0, 1], [2, 3], [4]]);
  });
  it('keeps closing words with the last step, and every block exactly once', () => {
    expect(steps('quiz', 'quote')).toEqual([[0, 1]]);
    expect(steps('text')).toEqual([[0]]);
    const all = steps('text', 'quote', 'image', 'callout', 'lottie', 'table', 'text', 'quiz').flat();
    expect(all).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(steps()).toEqual([]);
  });
  it('reaches 100 on the last step', () => {
    expect([stepsProgress(0, 4), stepsProgress(3, 4), stepsProgress(0, 0)]).toEqual([25, 100, 0]);
  });
});
