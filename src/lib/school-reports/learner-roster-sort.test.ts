import { describe, expect, it } from 'vitest';
import { compareLearnersForRoster, resolveLearnerGradeForDisplay } from './aggregate';

describe('school report learner roster order', () => {
  it('sorts by academic grade, class, then learner name', () => {
    const learners = [
      { name: 'Mike', className: 'Senior', gradeLabel: 'SS 2', classLabel: 'Blue' },
      { name: 'Zara', className: 'Primary', gradeLabel: 'Basic 1', classLabel: 'Gold' },
      { name: 'Osa', className: 'Primary', gradeLabel: 'Basic 1', classLabel: 'Gold' },
      { name: 'Ada', className: 'Junior', gradeLabel: 'JSS 1', classLabel: 'A' },
      { name: 'Ben', className: 'Primary', gradeLabel: 'Basic 2', classLabel: 'Gold' },
    ];
    expect([...learners].sort(compareLearnersForRoster).map((learner) => learner.name)).toEqual([
      'Osa', 'Zara', 'Ben', 'Ada', 'Mike',
    ]);
  });
});

describe('grade and class columns', () => {
  const className = 'Franej · Young Innov · Basic 1-3';
  it('repairs a saved report that cut the class range in two', () => {
    expect(resolveLearnerGradeForDisplay({ className, gradeLabel: 'Basic 1', classLabel: 'Franej · Young Innov · -3' }))
      .toEqual({ gradeLabel: 'Basic 1-3', classLabel: 'Franej · Young Innov' });
    expect(resolveLearnerGradeForDisplay({ className: 'Franej · Young Innov · Basic 4', gradeLabel: 'Basic 4', classLabel: 'Franej · Young Innov ·' }))
      .toEqual({ gradeLabel: 'Basic 4', classLabel: 'Franej · Young Innov' });
  });
  it('keeps the grade a learner is really in', () => {
    expect(resolveLearnerGradeForDisplay({ className, gradeLabel: 'Basic 2', classLabel: 'Franej · Young Innov' }))
      .toEqual({ gradeLabel: 'Basic 2', classLabel: 'Franej · Young Innov' });
  });
});
