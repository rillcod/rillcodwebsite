import { describe, expect, it } from 'vitest';
import { schemeWeeks, type TermScheme } from '@/lib/academic/term-scheme';
import { findGreyscaleViolations } from './greyscale';
import { bookWeeks, buildTermBookHTML, termBookCost } from './term-book';

const plan = { carried_weeks: [3], weeks: [
  { week: 1, topic: 'Variables: Keeping Score', subtopics: ['Make a score'], lesson_plan: { objectives: ['Students will make a variable'], classwork: { instructions: 'Make a cat that counts <mangoes>. Then add one more fruit.' } } },
  { week: 2, topic: 'First Assessment: Variables', type: 'assessment', subtopics: ['Variables'] },
  { week: 3, topic: 'Moved to next term' },
  { week: 4, topic: 'End-of-Term Project: Our Game', type: 'project' },
] };
const scheme: TermScheme = {
  id: 'p', classId: 'c', className: 'Basic 4', schoolName: 'Sunflower', courseTitle: 'Creative Coding', termLabel: 'Second Term 2026/2027',
  currentWeek: null, state: 'not_started', weeks: schemeWeeks(plan, '2027-01-11'),
  carriedIn: [{ planId: 'o', week: 9, topic: 'Mini-Game Design', from: 'First Term', taught: false }, { planId: 'o', week: 8, topic: 'Already done', from: 'First Term', taught: true }],
};

describe('the activity book for a term', () => {
  const html = buildTermBookHTML(scheme);
  it('has one page for each topic this class will be taught', () => {
    expect(bookWeeks(scheme).map((week) => week.topic)).toEqual(['Mini-Game Design', 'Variables: Keeping Score', 'First Assessment: Variables', 'End-of-Term Project: Our Game']);
    expect(html).not.toContain('Moved to next term');
    expect(html.match(/<section class="page /g)).toHaveLength(termBookCost(scheme).pages);
    expect(termBookCost(scheme)).toEqual({ pages: 11, perCopy: 11 * 40 });
    // A young class has one page for each lesson.
    expect(termBookCost({ ...scheme, className: 'Basic 2' }).pages).toBe(9);
  });
  it('uses the lesson’s own task and aims, safely', () => {
    expect(html).toContain('Make a cat that counts &lt;mangoes&gt;.');
    expect(html).toContain('Make a score');
    expect(html).toContain('Sunflower');
  });
  it('has a square on each lesson that opens its own practice', () => {
    const scan = { 'now:1': '/practice/abc', 'from:o:9': '/practice/def' };
    const linked = buildTermBookHTML(scheme, { scan });
    expect(linked.match(/class="tb-scan"/g)).toHaveLength(2);
    expect(html).not.toContain('class="tb-scan"');
    expect(html).not.toContain('Scan the square');
    expect(findGreyscaleViolations(linked)).toEqual([]);
  });
  it('prints the working pages in one ink', () => {
    expect(findGreyscaleViolations(html)).toEqual([]);
  });
});
