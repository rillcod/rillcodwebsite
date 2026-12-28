import { describe, expect, it } from 'vitest';
import { dueWords, kidLook, whatNow } from './today';

const now = Date.parse('2027-01-12T10:00:00+01:00');
const work = (id: string, due_date: string | null, status?: string, assignment_type = 'homework') => ({ id, title: id, due_date, assignment_type, assignment_submissions: status ? [{ status }] : [] });

describe('what a learner should do now', () => {
  it('puts the most pressing thing first', () => {
    const list = whatNow({
      exams: [{ id: 'later', title: 'x', duration_minutes: 30, start_date: '2027-02-01', session_status: null }, { id: 'new', title: 'x', duration_minutes: 30, start_date: null, session_status: null }, { id: 'open', title: 'x', duration_minutes: 30, start_date: null, session_status: 'in_progress' }],
      lesson: { id: 'l', title: 'Loops' }, cards: 4, team: { path: '/my-team/k', name: 'Team Lions', next: 'Plan it on paper', role: 'Builder' },
      works: [work('soon', '2027-01-14'), work('old', '2027-01-08'), work('back', '2027-01-20', 'returned_for_revision', 'project'), work('sent', '2027-01-08', 'submitted'), work('marked', null, 'graded')],
    }, now);
    expect(list.map((one) => one.key)).toEqual(['exam-open', 'exam-new', 'work-back', 'lesson-l', 'work-old', 'work-soon', 'team', 'cards']);
    expect(list[2].href).toBe('/dashboard/projects/back');
  });
  it('is empty when nothing is waiting', () => expect(whatNow({ team: { path: '', name: 'A', next: null, role: null } }, now)).toEqual([]));
  it('says days the way people do', () => {
    expect(dueWords('2027-01-12T22:00:00+01:00', now)).toBe('For today');
    expect(dueWords('2027-01-13T08:00:00+01:00', now)).toBe('For tomorrow');
    expect(dueWords('2027-01-15T08:00:00+01:00', now)).toBe('For Friday');
    expect(dueWords('2027-01-11T08:00:00+01:00', now)).toBe('It was for yesterday');
    expect(dueWords('2027-01-02T08:00:00+01:00', now)).toBe('10 days late');
    expect(dueWords(null, now)).toBe('No last day');
  });
  it('gives the bigger look to primary learners only', () => {
    expect([kidLook('Basic 3'), kidLook('Nursery 2'), kidLook('JSS 1'), kidLook('SS 2'), kidLook(null), kidLook('Adult')]).toEqual([true, true, false, false, false, false]);
  });
});
