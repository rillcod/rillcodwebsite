import { describe, expect, it } from 'vitest';
import { schemeDates, schemeHtml, schemeMessage, schemeNotes, schemePosition, schemeRows, schemeSummary, schemeWeeks, weeksToConfirm, type SchemeWeek, type TermScheme } from './term-scheme';
import { markChangedTopics } from './plan-from-release';

const plan = { weeks: [
  { week: 2, type: 'assessment', topic: 'First Test <b>', subtopics: ['Loops'], notes: 'STAFF ONLY' },
  { week: 1, type: 'lesson', topic: 'Welcome', subtopics: ['Sprites', 'Motion'], lesson_plan: { objectives: ['Move a sprite'], assignment: { title: 'ANSWERS' } } },
  { week: 1, type: 'lesson', topic: 'Sounds', subtopics: ['Motion', 'Sound'] },
  { week: 3, type: 'examination', topic: 'Final project' },
  { week: 4, topic: '' },
] };

describe('weeks a teacher confirms together', () => {
  const week = (n: number, extra: Partial<SchemeWeek> = {}) => ({ week: n, taught: false, carried: false, ...extra }) as SchemeWeek;
  const weeks = [week(1, { taught: true }), week(2), week(3, { carried: true }), week(4), week(5)];
  it('offers only weeks gone by, never a taught or moved one', () => {
    expect(weeksToConfirm({ weeks, state: 'running', currentWeek: 5 })).toEqual([2, 4]);
    expect(weeksToConfirm({ weeks, state: 'finished', currentWeek: null })).toEqual([2, 4, 5]);
    expect(weeksToConfirm({ weeks, state: 'not_started', currentWeek: null })).toEqual([]);
  });
});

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

describe('scheme of work and the main curriculum', () => {
  const python = { weeks: [
    { week: 1, topic: 'Variables' }, { week: 2, topic: 'Loops', objectives: 'Students will write a loop.' },
    { week: 3, topic: 'Foundations Checkpoint: Data' }, { week: 4, topic: 'Functions' }, { week: 5, topic: 'End-of-Term Project: Mini App' },
  ], carried_weeks: [4], term_activities: [{ kind: 'first_test', label: 'First Test', start: '2026-09-16', end: '2026-09-18' }] };

  it('finds tests by their words, says what they cover, and fills points an older plan lost', () => {
    const weeks = schemeWeeks(python, '2026-09-01', [], [{ topic: 'loops', subtopics: ['for and while'] }]);
    expect(weeks.map((w) => w.kind)).toEqual(['lesson', 'lesson', 'test', 'lesson', 'exam']);
    expect(weeks[1]).toMatchObject({ points: ['for and while'], goals: ['Write a loop.'] });
    expect(weeks[2].points).toEqual(['Variables', 'Loops']);
    expect(weeks[4].points).toEqual(['Variables', 'Loops']);
    expect(weeks[3].carried).toBe(true);
    expect(schemeSummary(weeks)).toBe('2 lessons, 1 test and 1 examination. 0 of 4 weeks marked as taught.');
  });

  it('puts a school test in its place on the calendar', () => {
    const weeks = schemeWeeks(python, '2026-09-01');
    const dates = schemeDates(python, weeks);
    expect(dates[0]).toMatchObject({ when: '16 Sept to 18 Sept', covers: ['Variables', 'Loops'] });
    expect(schemeRows({ weeks, dates }).map((row) => row.week?.week ?? row.date?.kind)).toEqual([1, 2, 3, 'first_test', 4, 5]);
  });

  it('tells the office when the class, the released edition and the main curriculum differ', () => {
    const terms = [{ term: 1, weeks: [{ topic: 'Variables' }, { topic: 'Lists' }] }];
    const input = { termNumber: 1, weeks: [], planReleaseId: 'old', planTopics: [{ topic: 'Variables' }, { topic: 'Loops' }], adopted: { id: 'new', terms }, main: { terms: [{ term: 1, weeks: [{ topic: 'Sets' }, { topic: 'Lists' }] }] } };
    expect(schemeNotes({ ...input, forOffice: true })).toHaveLength(3);
    expect(schemeNotes({ ...input, forOffice: true })[1]).toContain('no Second Term topics');
    expect(schemeNotes({ ...input, forOffice: false })).toHaveLength(1);
    expect(schemeNotes({ ...input, planReleaseId: 'new', forOffice: false })).toEqual([]);
  });

  it('marks a rewritten topic as this class only', () => {
    const [same, changed] = markChangedTopics([{ week: 1, topic: 'A' }, { week: 2, topic: 'B' }], [{ week: 1, topic: ' a ' }, { week: 2, topic: 'C' }]);
    expect(same).not.toHaveProperty('is_customized');
    expect(changed).toMatchObject({ is_customized: true, original_topic: 'B' });
  });
});
