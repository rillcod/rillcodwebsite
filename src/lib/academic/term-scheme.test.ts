import { describe, expect, it } from 'vitest';
import { schemeHtml, schemeMessage, schemePosition, schemeWeeks, type TermScheme } from './term-scheme';

const plan = { weeks: [
  { week: 2, type: 'assessment', topic: 'First Test <b>', subtopics: ['Loops'], notes: 'STAFF ONLY' },
  { week: 1, type: 'lesson', topic: 'Welcome', subtopics: ['Sprites', 'Motion'], lesson_plan: { objectives: ['Move a sprite'], assignment: { title: 'ANSWERS' } } },
  { week: 1, type: 'lesson', topic: 'Sounds', subtopics: ['Motion', 'Sound'] },
  { week: 3, type: 'examination', topic: 'Final project' },
  { week: 4, topic: '' },
] };

describe('scheme of work', () => {
  const weeks = schemeWeeks(plan, '2026-09-01', [1]);

  it('puts weeks in order with dates, joins two sessions and leaves staff notes out', () => {
    expect(weeks.map((w) => [w.week, w.starts, w.kind, w.taught])).toEqual([[1, '1 Sept', 'lesson', true], [2, '8 Sept', 'test', false], [3, '15 Sept', 'exam', false]]);
    expect(weeks[0]).toMatchObject({ topic: 'Welcome / Sounds', points: ['Sprites', 'Motion', 'Sound'], goals: ['Move a sprite'] });
    expect(JSON.stringify(weeks)).not.toMatch(/STAFF ONLY|ANSWERS/);
    expect(schemeWeeks(null, null)).toEqual([]);
  });

  it('knows where the class is on the calendar', () => {
    expect(schemePosition(weeks, '2026-09-01', new Date(2026, 8, 9))).toEqual({ currentWeek: 2, state: 'running' });
    expect(schemePosition(weeks, '2026-09-01', new Date(2026, 7, 9)).state).toBe('not_started');
    expect(schemePosition(weeks, '2026-09-01', new Date(2026, 11, 9)).state).toBe('finished');
    expect(schemePosition(weeks, null).state).toBe('undated');
  });

  it('prints one sheet per class with safe text, and makes a short message', () => {
    const scheme: TermScheme = { id: 'p', classId: 'c', className: 'Basic 4', schoolName: 'Sample School', courseTitle: 'Scratch', termLabel: 'First Term 2026/2027', currentWeek: 1, state: 'running', weeks };
    const html = schemeHtml([scheme, scheme]);
    expect(html.match(/<section>/g)).toHaveLength(2);
    expect(html).toContain('First Test &lt;b&gt;');
    expect(schemeMessage(scheme)).toContain('Week 3 (from 15 Sept): Final project [Examination]');
  });
});
