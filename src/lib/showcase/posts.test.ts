import { describe, expect, it } from 'vitest';
import { articlePost, lettersIn, MOST, namesIn, ownPost, PLACES, resultsPost, workPost } from './posts';

const work = { kind: 'site' as const, title: 'Birds of Nigeria', about: 'A page with a quiz', school: 'Green School', link: 'https://x.test/site/1' };
describe('ready-made posts', () => {
  it('says what was made, and never who made it', () => {
    const post = workPost(work, ['Testa Learner']);
    expect(post.words.whatsapp).toContain('“Birds of Nigeria” from Green School');
    expect(post.words.whatsapp).toContain('A page with a quiz.');
    expect(post.words.whatsapp).toContain('https://x.test/site/1');
    expect(post.words.instagram).not.toContain('https://');
  });
  it('leaves out words that hold a learner’s name', () => {
    const post = workPost({ ...work, title: 'Testa’s birds', about: 'Made by learner' }, ['Testa Learner']);
    expect(JSON.stringify(post)).not.toMatch(/Testa|Made by/);
    expect(post.line).toBe('Our learners built a website');
    expect(namesIn('TÉSTA page', ['Testa Learner'])).toBe(true);
    expect(namesIn('A best page', ['Al Be'])).toBe(false);
  });
  it('tells results in numbers only, and only true ones', () => {
    const facts = { school: 'Green School', term: 'First Term 2026/2027', learners: 40, strong: 25, schools: 1, courses: ['Python', 'Scratch'] };
    expect(resultsPost(facts)!.words.whatsapp).toContain('25 of them scored 70 or more.');
    expect(resultsPost(facts)!.words.whatsapp).toContain('They worked on Python and Scratch.');
    expect(resultsPost({ ...facts, strong: 10 })!.words.whatsapp).not.toContain('scored');
    expect(resultsPost({ ...facts, learners: 9 })).toBeNull();
    expect(resultsPost({ ...facts, school: null, schools: 8 })!.words.whatsapp).toContain('in 8 schools');
  });
  it('fits every place, and keeps the link where it can be pressed', () => {
    const link = 'https://www.rillcod.com/articles/is-ai-safe-for-children';
    const post = articlePost('Is AI safe for children?', 'This sentence is about children and AI. '.repeat(30).trim(), link);
    for (const place of PLACES) if (MOST[place]) expect(lettersIn(post.words[place], place), place).toBeLessThanOrEqual(MOST[place]!);
    for (const place of ['whatsapp', 'facebook', 'x', 'threads', 'linkedin'] as const) expect(post.words[place]).toContain(link);
    expect(post.words.x).toContain('This sentence is about children and AI.');
    expect(post.words.tiktok).not.toContain('https://');
    expect(lettersIn('See https://www.rillcod.com/a-very-long-address-that-counts-as-23', 'x')).toBe(27);
  });
  it('writes the office’s own words without adding a link nobody gave', () => {
    const post = ownPost(' New term ', 'We start on Monday.\n\nSee you there.');
    expect(post.line).toBe('New term');
    expect(post.words.facebook).toContain('We start on Monday.\n\nSee you there.');
    expect(post.words.facebook).not.toContain('See it here');
    expect(post.words.facebook).not.toContain('Want this in your child');
  });
});
