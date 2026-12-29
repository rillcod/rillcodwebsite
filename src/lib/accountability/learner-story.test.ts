import { describe, expect, it } from 'vitest';
import { tellStory } from './learner-story';

const report = (over: object) => ({ term_id: 'now', report_term: null, report_period: null, course_name: 'Python', overall_score: 70, is_published: false, teacher_id: 't', instructor_name: null, created_at: '2026-12-08T10:00:00Z', published_at: null, ...over });
const raw = {
  person: { grade: 'JSS 1', school_name: 'Hill', created_at: '2026-01-10T10:00:00Z', last_login: null },
  home: { id: 'c1', name: 'Hill · JSS 1-3', teacher_id: 't' },
  terms: [{ id: 'now', label: 'First Term 2026/2027', current: true, start: '2026-09-01' }, { id: 'old', label: 'Third Term 2025/2026', current: false, start: '2026-04-30' }],
  reports: [report({}), report({ term_id: 'old', is_published: true, created_at: '2026-07-08T10:00:00Z', published_at: '2026-07-10T10:00:00Z', overall_score: 81 })],
  register: [{ term_id: 'old', class_name: 'Hill · Basic', status: 'completed', started_at: '2026-04-30T08:00:00Z', ended_at: '2026-08-05T08:00:00Z', reinstated_at: null, notes: null, updated_by: null }],
  marks: [{ status: 'present', term_id: 'now', date: '2026-10-02' }, { status: 'absent', term_id: 'now', date: '2026-10-09' }, { status: 'present', term_id: 'old', date: '2026-06-01' }],
  parents: [], names: new Map([['t', 'Ngozi']]),
};

describe('one child’s story', () => {
  it('keeps this term apart from earlier terms', () => {
    const story = tellStory(raw);
    expect(story.now).toMatchObject({ published: null, drafts: [{ score: 70, published: false }] });
    expect(story.earlier).toMatchObject([{ term: 'Third Term 2025/2026', score: 81, published: true }]);
    expect(story.lessons).toEqual({ came: 1, of: 2, last: '2026-10-02' });
  });
  it('tells what happened, newest first, with who and when', () => {
    expect(tellStory(raw).steps.map((s) => s.text)).toEqual([
      'First Term 2026/2027 result written for Ngozi: Python', 'Finished Hill · Basic, Third Term 2025/2026', 'Third Term 2025/2026 result published', 'Third Term 2025/2026 result written for Ngozi: Python',
      'Put in Hill · Basic, Third Term 2025/2026', 'Account made',
    ]);
  });
});
