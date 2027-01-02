import { describe, expect, it } from 'vitest';
import { countClasses, countFigures, countSchools, countTeachers, expected, missingFor, pileDrafts, pointsOf, resultsApart } from './figures';
import type { Person } from './types';

let n = 0;
const learner = (over: Partial<Person> = {}): Person => ({
  id: `p${++n}`, full_name: 'Ada', email: null, role: 'student', is_active: true, enrollment_type: 'school', school_id: 's1', school_name: 'Hill',
  class_id: 'c1', class_from_roster: 'Basic 4', class_on_profile: 'Basic 4', roster_status: 'active', group: 'here',
  reports_total: 0, reports_published: 0, reports_draft: 0, has_parent_contact: false, has_parent_email: false, flags: [], ...over,
});
const klass = (id: string, over = {}) => ({ id, name: id, school_id: 's1', teacher_id: 't1', status: 'active', ...over });
const school = (id: string, status = 'approved') => ({ id, name: id, city: null, state: null, status });

describe('one count for the whole page', () => {
  const people = [
    learner({ reports_published: 1, reports_draft: 1, has_parent_email: true, has_parent_contact: true }), learner({ reports_draft: 1 }), learner(),
    learner({ group: 'check', reports_published: 1, class_id: null, class_from_roster: null }), learner({ group: 'left', reports_draft: 3 }),
    learner({ role: 'teacher', group: 'here' }),
  ];

  it('keeps last session out of this session, and the results add up to the learners here', () => {
    const f = countFigures(people);
    expect([f.here, f.check, f.left]).toEqual([3, 1, 1]);
    expect([f.published, f.waiting, f.none]).toEqual([1, 1, 1]);
    expect(f.placed).toBe(3);
  });

  it('gives no score where nobody is here', () => {
    expect(countFigures([learner({ group: 'check' })]).score).toBeNull();
    expect(countFigures([learner({ reports_published: 1, has_parent_contact: true })]).score).toBe(100);
  });

  it('asks nothing of somebody who left, and only one question about somebody not checked', () => {
    expect(missingFor(learner({ group: 'left', flags: ['no_class', 'no_parent_email'] }))).toEqual(['withdrawn']);
    expect(missingFor(learner({ group: 'check' }))).toEqual(['not_checked']);
    // An old "withdrawn" line from another class does not follow a learner who is here.
    expect(missingFor(learner({ flags: ['withdrawn'], reports_published: 1, has_parent_contact: true, has_parent_email: true }))).toEqual([]);
  });

  it('gives schools and classes that add up to the same totals', () => {
    const list = [...people, learner({ school_id: null, class_id: null, class_from_roster: null }), learner({ school_id: 's2', class_id: 'c2', group: 'check' })];
    const classes = countClasses(list, [klass('c1'), klass('c2', { school_id: 's2' }), klass('old', { status: 'completed' })], new Map([['s1', 'Hill']]), new Map([['t1', 'Amaka']]));
    expect(classes.map((c) => c.id).sort()).toEqual(['c1', 'c2']);
    const schools = countSchools(list, [school('s1'), school('s2'), school('s3'), school('s4', 'pending')], classes);
    const total = countFigures(list);
    for (const key of ['here', 'check', 'left', 'published', 'waiting', 'none'] as const) expect(schools.reduce((sum, s) => sum + s[key], 0)).toBe(total[key]);
    expect(Object.fromEntries(schools.map((s) => [s.id, s.kind]))).toEqual({ s1: 'here', '': 'here', s2: 'check', s3: 'empty', s4: 'prospect' });
    expect(schools.find((s) => s.id === 's2')?.todo).toEqual(['1 not checked yet']);
  });

  it('asks for no result from a school that joined after the term ended', () => {
    const late = learner({ after_term: true });
    const f = countFigures([late]);
    expect([f.here, f.none, f.fresh]).toEqual([1, 0, 1]);
    // In a class (30) and no parent to reach (0), out of the 70 points that can be earned.
    expect(f.score).toBe(43);
    expect(missingFor(late)).not.toContain('no_report');
    expect(countFigures([learner({ after_term: true, reports_published: 1 })]).published).toBe(1);
    const both = countFigures([late, learner({ reports_published: 1 })]);
    expect([expected(both), pointsOf('published', both)]).toEqual([1, 30]);
  });

  it('names the year of an old term and keeps this term first', () => {
    const terms = new Map([['now', { label: 'First Term 2026/2027', current: true }], ['old', { label: 'Third Term 2025/2026', current: false }]]);
    const row = (term_id: string, student_id: string) => ({ student_id, teacher_id: 't1', instructor_name: null, course_name: 'Python', term_id, created_at: '2026-12-18T00:00:00Z' });
    const piles = pileDrafts([row('old', 'x'), row('old', 'y'), row('now', 'x')], terms, new Map([['t1', 'Zainab']]), new Map([['x', 'here']]), Date.parse('2026-12-28T00:00:00Z'));
    expect(piles.map((p) => [p.term, p.results, p.not_here, p.oldest_days])).toEqual([['First Term 2026/2027', 1, 0, 10], ['Third Term 2025/2026', 2, 1, 10]]);
  });

  it('adds up each teacher from their open classes, and says how long they have been away', () => {
    const line = (over: object) => ({ id: 'c', name: 'C', open: true, school_id: null, school: null, teacher_id: 't1', teacher: 'Amaka', ...countFigures([]), ...over });
    const now = Date.parse('2026-12-28T12:00:00Z');
    const list = countTeachers([line({ check: 3, here: 2, none: 2 }), line({ here: 1, waiting: 1 }), line({ open: false, check: 9 }), line({ teacher_id: 't2', teacher: 'Zoe' }), line({ teacher_id: null, teacher: null, check: 5 })], new Map([['t1', '2026-12-18T12:00:00Z']]), now, new Map([['t1', '0803']]), new Map([['t1', '2026-12-26T11:00:00Z']]));
    expect(list).toEqual([{ id: 't1', name: 'Amaka', here: 3, check: 3, published: 0, waiting: 1, none: 2, fresh: 0, days: 10, phone: '0803', reminded: 2 }, { id: 't2', name: 'Zoe', here: 0, check: 0, published: 0, waiting: 0, none: 0, fresh: 0, days: null, phone: null, reminded: null }]);
  });

  it('accounts for every result saved, and says why some are not counted', () => {
    const f = countFigures([learner({ group: 'here', reports_published: 1 }), learner({ group: 'check', reports_published: 1 }), learner({ group: 'check', reports_draft: 1 })]);
    expect([f.published, f.waiting, f.apart_published, f.apart_waiting]).toEqual([1, 0, 1, 1]);
    expect(resultsApart(f)).toBe('3 learners have a result this term: 2 published, 1 not. 2 of them have not been checked as here, so those are not in the count above.');
    expect(resultsApart(countFigures([learner({ group: 'here', reports_published: 1 })]))).toBe('');
  });
});
