import { describe, expect, it } from 'vitest';
import { buildTermStudents, canSeeTermStudent, leftBeforeTermEnd, reportFlags, termClassSummary, type TermLearner, type TermReport } from './term-students';

const learner = (id: string, over: Partial<TermLearner> = {}): TermLearner => ({
  id, full_name: id, email: null, gender: null, grade: 'JSS 3', school_id: 'sch', school_name: 'Key', section_class: 'JSS 3A',
  class_id: 'now', is_active: true, enrollment_type: 'school', profile_image_url: null, ...over,
});
const report = (id: string, student_id: string, over: Partial<TermReport> = {}): TermReport => ({
  id, student_id, student_name: null, teacher_id: 'old-teacher', course_id: 'c1', course_name: 'Python', class_id: null,
  section_class: 'JSS 2A', student_grade: 'JSS 2', school_id: 'sch', school_name: 'Key', school_section: 'school', term_id: 't3',
  report_term: 'Third Term', report_period: '2025/2026', report_date: null, instructor_name: null, overall_score: 60, overall_grade: 'B',
  engagement_metrics: null, is_published: true, updated_at: '2026-07-01', ...over,
});
const classes = [{ id: 'now', name: 'JSS 3A', school_id: 'sch' }, { id: 'old', name: 'JSS  2a', school_id: 'sch' }];

describe('who had a result in a term', () => {
  it('lists a learner who changed class under the class they were in then', () => {
    const [s] = buildTermStudents({ learners: [learner('ada')], reports: [report('r', 'ada')], classes });
    expect(s.placement).toMatchObject({ class_name: 'JSS 2A', grade: 'JSS 2', class_id: 'old', source: 'report' });
    expect(s.moved_to).toBe('JSS 3A');
  });
  it('does not call a different spelling a move', () => {
    const [s] = buildTermStudents({
      learners: [learner('ada', { class_id: null, section_class: 'Franej GRA · Basic 4 - 6' })],
      reports: [report('r', 'ada', { section_class: 'Franej Gra · Basic 4-6' })], classes,
    });
    expect(s.moved_to).toBeNull();
  });
  it('never links a past result to today’s class by guesswork', () => {
    const [s] = buildTermStudents({ learners: [learner('ada')], reports: [report('r', 'ada', { section_class: 'Closed Class' })], classes });
    expect(s.placement.class_id).toBeNull();
  });
  it('keeps a draft that sits beside a published result', () => {
    const [s] = buildTermStudents({
      learners: [learner('ada')],
      reports: [report('d', 'ada', { is_published: false, updated_at: '2026-07-09' }), report('p', 'ada')], classes,
    });
    expect(s.reports.map((r) => r.id)).toEqual(['p', 'd']);
    expect(reportFlags(s.reports)).toEqual({ published: 1, drafts: 1 });
    expect(termClassSummary([s])[0]).toMatchObject({ students: 1, published: 1, drafts: 1 });
  });
  it('goes by the class register, so a misspelt report label cannot split a class', () => {
    const roster = (student_id: string) => ({ student_id, class_id: 'old', term_id: 't3', school_id: 'sch' });
    const list = buildTermStudents({
      learners: [learner('ada'), learner('bola'), learner('chi')],
      reports: [report('r', 'ada', { section_class: 'JS 2 A' }), report('q', 'bola')],
      rosters: [roster('ada'), roster('bola'), roster('chi')], classes,
    });
    expect(termClassSummary(list)).toHaveLength(1);
    expect(termClassSummary(list)[0]).toMatchObject({ class_id: 'old', students: 3, published: 2 });
  });
  it('keeps the class name of that term after the class is renamed or deleted', () => {
    const row = { student_id: 'ada', term_id: 't3', school_id: 'sch', class_name: 'JSS 2 Gold' };
    const place = (class_id: string | null) => buildTermStudents({ learners: [learner('ada')], reports: [], rosters: [{ ...row, class_id }], classes })[0].placement;
    expect(place('old')).toMatchObject({ class_name: 'JSS 2 Gold', class_id: 'old' });
    expect(place(null)).toMatchObject({ class_name: 'JSS 2 Gold', class_id: null });
  });
  it('tells a later move from someone who left during the term', () => {
    const row = (started_at: string, ended_at: string | null, status = 'withdrawn') => ({ student_id: 'ada', class_id: 'old', term_id: 't3', school_id: 'sch', started_at, ended_at, status });
    const end = '2026-08-05';
    expect(leftBeforeTermEnd(row('2026-04-30', '2026-11-26'), end)).toBe(false);
    expect(leftBeforeTermEnd(row('2026-04-30', '2026-07-08'), end)).toBe(false);
    expect(leftBeforeTermEnd(row('2026-04-30', '2026-05-20'), end)).toBe(true);
    expect(leftBeforeTermEnd(row('2026-07-20', '2026-07-21'), end)).toBe(true);
    expect(leftBeforeTermEnd(row('2026-04-30', null, 'active'), end)).toBe(false);
  });
  it('drops a learner corrected off the list, and follows one moved to another class', () => {
    const off = { student_id: 'ada', class_id: 'old', term_id: 't3', school_id: 'sch', status: 'withdrawn', started_at: '2026-04-30', ended_at: '2026-04-30' };
    const build = (rosters: any[]) => buildTermStudents({ learners: [learner('ada')], reports: [], rosters, classes, termEnd: '2026-08-05' });
    expect(build([off])).toEqual([]);
    expect(build([off, { ...off, class_id: 'now', status: 'completed', ended_at: '2026-08-05' }])[0].placement.class_id).toBe('now');
  });
  it('includes a learner on the term’s class list with no report yet', () => {
    const [s] = buildTermStudents({ learners: [learner('bola')], reports: [], rosters: [{ student_id: 'bola', class_id: 'old', term_id: 't3', school_id: 'sch' }], classes });
    expect(s).toMatchObject({ reports: [], placement: { class_id: 'old', source: 'roster' } });
  });
});

describe('who may see them', () => {
  const [s] = buildTermStudents({ learners: [learner('ada')], reports: [report('r', 'ada')], classes });
  const teacher = { role: 'teacher', id: 'me', schoolIds: ['sch'], classIds: [] as string[] };
  it('shows a teacher their own reports and classes only', () => {
    expect(canSeeTermStudent({ ...teacher, id: 'old-teacher' }, s)).toBe(true);
    expect(canSeeTermStudent({ ...teacher, classIds: ['now'] }, s)).toBe(true);
    expect(canSeeTermStudent(teacher, s)).toBe(false);
  });
  it('keeps schools and other roles apart', () => {
    expect(canSeeTermStudent({ role: 'school', id: 'x', schoolIds: ['other'], classIds: [] }, s)).toBe(false);
    expect(canSeeTermStudent({ role: 'school', id: 'x', schoolIds: ['sch'], classIds: [] }, s)).toBe(true);
    expect(canSeeTermStudent({ role: 'student', id: 'ada', schoolIds: ['sch'], classIds: ['now'] }, s)).toBe(false);
  });
});
