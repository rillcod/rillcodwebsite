import { describe, expect, it } from 'vitest';
import { projectLanguage, projectParts, starterCode } from './project-steps';

describe('the steps of a project', () => {
  const text = 'Ada needs a score board.\n\n1. **Plan it.** Draw the page.\n2) Build it\n   Type this:\n   ```python\n   for name in names:\n       print(name)\n   # 3. not a step\n   ```\n- Run it.\n\nWhat to hand in:\n- The code\n- A picture';
  it('reads the story, the steps and what to hand in', () => {
    const parts = projectParts(text);
    expect(parts.map((part) => [part.kind, part.title])).toEqual([['words', ''], ['step', 'Plan it. Draw the page.'], ['step', 'Build it'], ['section', 'What to hand in']]);
    expect(parts[3].text).toBe('- The code\n- A picture');
  });
  it('keeps the spaces inside the code', () => {
    const build = projectParts(text)[2].text;
    expect(build).toContain('for name in names:\n');
    expect(build).toContain('    print(name)');
    expect(build).toContain('# 3. not a step');
  });
  it('shows plain words when there are no steps', () => {
    expect(projectParts('Make a poster.')).toEqual([{ kind: 'words', title: '', text: 'Make a poster.' }]);
    expect(projectParts('')).toEqual([]);
  });
});

describe('the language of a project', () => {
  it('comes from the project first, then its course', () => {
    expect(projectLanguage({ instructions: 'Type:\n```python\nprint(1)\n```', category: 'coding' })).toBe('python');
    expect(projectLanguage({ title: 'Our school web page', courses: { title: 'Python for Beginners' } })).toBe('html');
    expect(projectLanguage({ title: 'Score board', courses: { title: 'Python for Beginners' } })).toBe('python');
    expect(projectLanguage({ title: 'A dancing cat', courses: { title: 'Scratch' } })).toBeNull();
    expect(projectLanguage({ title: 'Poster', category: 'design' })).toBe('html');
  });
});

it('opens the editor with the first code of the steps', () => {
  expect(starterCode('1. Build it\n   ```python\n   for a in b:\n       print(a)\n   ```')).toBe('for a in b:\n    print(a)');
  expect(starterCode('1. Draw it')).toBe('');
});
