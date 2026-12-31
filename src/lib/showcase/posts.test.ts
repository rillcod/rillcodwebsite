import { describe, expect, it } from 'vitest';
import { namesIn, resultsPost, workPost } from './posts';

const work = { kind: 'site' as const, title: 'Birds of Nigeria', about: 'A page with a quiz', school: 'Green School', link: 'https://x.test/site/1' };
describe('ready-made posts', () => {
  it('says what was made, and never who made it', () => {
    const post = workPost(work, ['Testa Learner']);
    expect(post.whatsapp).toContain('“Birds of Nigeria” from Green School');
    expect(post.whatsapp).toContain('A page with a quiz.');
    expect(post.whatsapp).toContain('https://x.test/site/1');
    expect(post.instagram).not.toContain('https://');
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
    expect(resultsPost(facts)!.whatsapp).toContain('25 of them scored 70 or more.');
    expect(resultsPost(facts)!.whatsapp).toContain('They worked on Python and Scratch.');
    expect(resultsPost({ ...facts, strong: 10 })!.whatsapp).not.toContain('scored');
    expect(resultsPost({ ...facts, learners: 9 })).toBeNull();
    expect(resultsPost({ ...facts, school: null, schools: 8 })!.whatsapp).toContain('in 8 schools');
  });
});
