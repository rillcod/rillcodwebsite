import { describe, expect, it } from 'vitest';
import { articleIntro, articleProblem, articleSlug } from './article';

const long = `Dear Parents,\n\n## Why\n\n${'Coding helps a child to think. '.repeat(30)}`;
describe('an article on the website', () => {
  it('gets a clean address from its title', () => {
    expect(articleSlug('Is AI safe for children? What parents’ should know')).toBe('is-ai-safe-for-children-what-parents-should-know');
    expect(articleSlug('???')).toBe('article');
    expect(articleSlug('word '.repeat(40)).length).toBeLessThanOrEqual(70);
    expect(articleSlug('word '.repeat(40))).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
  it('opens with real sentences, not a greeting or heading', () => {
    expect(articleIntro(long)).toMatch(/^Coding helps a child to think\./);
    expect(articleIntro(long).length).toBeLessThanOrEqual(155);
    expect(articleIntro('**Short** one.')).toBe('Short one.');
  });
  it('stops what the public should not read', () => {
    expect(articleProblem('A title', long)).toBeNull();
    expect(articleProblem('', long)).toContain('title');
    expect(articleProblem('A title', `${long} on [date]`)).toContain('gaps');
    expect(articleProblem('A title', `${long} [see it](https://x.test/a)`)).toBeNull();
    expect(articleProblem('A title', 'Too short.')).toContain('too short');
    expect(articleProblem('A title', `${long} Our accredited course.`)).toContain('accredited');
  });
});
