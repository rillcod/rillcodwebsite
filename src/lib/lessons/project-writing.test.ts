import { describe, expect, it } from 'vitest';
import { projectParts, projectLanguage } from '@/lib/learning/project-steps';
import { projectWritingPrompt, tidyProject } from './project-writing';

const step = (title: string, code = '') => ({ title, do: 'Do this. Then that.', code, see: 'It shows 4.', stuck: 'Check the colon.' });
const raw = {
  title: 'A Score Board', description: 'Ada needs it.', opening: `"The game starts in ten minutes," says Ada. ${'The paper is torn and nobody knows the score. '.repeat(5)}`, finished: 'It shows every goal.',
  steps: [step('1. Plan it'), step('Build it', 'for goal in goals:\n    print(goal)'), step('Break it'), step('Add the twist'), step('Make it yours')],
  hand_in: ['Your code', 'A picture'], more: 'Show who is winning.', marks: [{ what: 'It works', full: 'x', points: 40 }, { what: 'Your idea', full: 'x', points: 40 }, { what: 'You explain it', full: 'x', points: 40 }],
  language: 'Python', category: 'coding', difficulty: 'beginner', tags: ['lists'],
};

describe('writing a project', () => {
  const { data, problems } = tidyProject(raw);
  it('reads as steps on the project page, with the code kept whole', () => {
    expect(problems).toEqual([]);
    const parts = projectParts(data.instructions);
    expect(parts.map((part) => part.kind)).toEqual(['words', 'step', 'step', 'step', 'step', 'step', 'section', 'section']);
    expect(parts[1].title).toBe('Plan it');
    expect(parts[2].text).toContain('```python\nfor goal in goals:\n    print(goal)\n```');
    expect(projectLanguage(data)).toBe('python');
  });
  it('always has marks that add up to 100', () => {
    expect(data.metadata.rubric.reduce((sum: number, mark: any) => sum + mark.maxPoints, 0)).toBe(100);
  });
  it('asks for code only when there is code to type', () => {
    expect(data.submission_types).toContain('code');
    expect(tidyProject({ ...raw, language: 'scratch' }).data.submission_types).toEqual(['screenshot', 'link', 'text']);
  });
  it('says what is missing', () => {
    expect(tidyProject({}).problems.length).toBeGreaterThan(3);
    expect(tidyProject({ ...raw, more: 'Your capstone awaits.' }).problems.join()).toMatch(/capstone/);
  });
  it('notices the class example handed out again, and an answer given away', () => {
    const code = 'friends = ["Ada"]\nfriends.append("Musa")\nprint(len(friends))';
    const same = { ...raw, steps: raw.steps.map((one) => ({ ...one, code })) };
    const read = tidyProject(same, `We made: ${code}`);
    expect(read.problems.join()).toMatch(/lesson again.*whole answer/);
    expect(tidyProject(raw, `We made: ${code}`).problems).toEqual([]);
  });
  it('tells the writer never to hand out the same work twice', () => {
    expect(projectWritingPrompt({ topic: 'Lists', grade: 'JSS 1' })).toContain('This is the next chapter');
    expect(projectWritingPrompt({ topic: 'Lists', grade: 'JSS 1' })).toContain('Two learners must never hand in the same work');
  });
});
