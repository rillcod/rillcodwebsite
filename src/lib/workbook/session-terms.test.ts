import { describe, expect, it } from 'vitest';
import type { TermScheme } from '@/lib/academic/term-scheme';
import { findGreyscaleViolations } from './greyscale';
import { sessionTerms } from './session-terms';
import { bookTerms, buildTermBookHTML, termBookCost } from './term-book';

const weeks = (name: string, n = 3) => Array.from({ length: n }, (_, i) => ({ week: i + 1, topic: `${name} loops ${i + 1}`, subtopics: ['Repeat a step', 'Count the steps'] }));
const course = { terms: [{ term: 1, weeks: weeks('Released one') }, { term: 2, weeks: weeks('Released two') }, { year: 2, term: 3, weeks: weeks('Next year') }] };
const base = { year: 1, own: [{ term: 1, planData: { weeks: weeks('Own one') } }], released: [course] };

describe('the terms of one course for a session', () => {
  it('uses the class’s own plan, then the released course, and never another year or term', () => {
    expect(sessionTerms(base).map((term) => [term.source, term.weeks[0]?.topic])).toEqual([['class', 'Own one loops 1'], ['released', 'Released two loops 1'], ['none', undefined]]);
  });
  it('marks a term that is only a draft', () => {
    expect(sessionTerms({ ...base, draft: { terms: [{ term: 3, weeks: weeks('Draft three') }] } })[2]).toMatchObject({ source: 'draft', label: 'Part 3' });
  });
});

describe('a term that repeats another', () => {
  const late = (names: string[]) => ({ terms: [{ term: 3, weeks: names.map((topic, i) => ({ week: i + 1, topic })) }] });
  const input = { ...base, own: [{ term: 1, planData: { weeks: ['God’s Gifts: Variables and Data Types', 'Loops & Iterations (while & for)', 'Functions'].map((topic, i) => ({ week: i + 1, topic })) } }], released: [late(['Variables and Data Types', 'Loops and Iterations', 'Something new'])] };
  it('is marked, and gives way to new topics the office has written', () => {
    expect(sessionTerms(input)[2]).toMatchObject({ source: 'released', repeats: true });
    expect(sessionTerms({ ...input, draft: late(['Web pages', 'Databases', 'Final project plan']) })[2]).toMatchObject({ source: 'draft', repeats: false });
  });
});

describe('choosing a book', () => {
  const session = sessionTerms({ ...base, draft: { terms: [{ term: 3, weeks: weeks('Draft three') }] } });
  const scheme = { id: 'p', classId: 'c', className: 'Basic 2', schoolName: 'S', courseTitle: 'Creative Coding', termLabel: 'First Term 2026/2027', currentWeek: null, state: 'not_started', carriedIn: [], weeks: session[0].weeks } as unknown as TermScheme;
  const pages = (html: string) => html.match(/<section class="page /g)!.length;
  it('makes one term, another term, or the whole session, and counts its pages', () => {
    for (const terms of [[1], [2], [1, 2, 3]]) for (const size of ['auto', 'one', 'two'] as const) {
      const choice = { session, number: 1, terms, pages: size };
      const html = buildTermBookHTML(scheme, choice);
      expect(pages(html)).toBe(termBookCost(scheme, choice).pages);
      expect(html.includes('Am I ready for my certificate?')).toBe(terms.includes(3));
      expect(html).toContain('My road to the certificate');
      expect(findGreyscaleViolations(html)).toEqual([]);
    }
    // Schools join in any term, so the book names no term and prints no date.
    const whole = buildTermBookHTML(scheme, { session, number: 1, terms: [1, 2, 3] });
    expect(whole).not.toMatch(/(First|Second|Third) Term|\b\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b/);
    expect(whole).toContain('Due date');
    expect(whole).toContain('Part 3');
    expect(buildTermBookHTML(scheme, { session, number: 1, terms: [2] })).not.toContain('Week 1: Own one');
  });
  it('leaves out only the lessons that were unticked', () => {
    expect(bookTerms(scheme, { session, number: 1, terms: [1, 2], skip: ['now:2', '2:1'] }).map((term) => term.weeks.map((week) => week.key))).toEqual([['now:1', 'now:3'], ['2:2', '2:3']]);
  });
  it('gives lessons on the same idea different tasks', () => {
    const titles = [...buildTermBookHTML(scheme, { session, number: 1, terms: [1] }).matchAll(/Level 2: ([^<]+)</g)].map((item) => item[1]);
    expect(new Set(titles).size).toBe(3);
  });
});
