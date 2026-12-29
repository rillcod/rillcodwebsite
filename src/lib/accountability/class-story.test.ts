import { describe, expect, it } from 'vitest';
import { between, classStories, taughtBy, teacherBefore, termTotals, trust, type RegisterRow } from './class-story';

const row = (student_id: string, class_id: string, term_id: string, over: Partial<RegisterRow> = {}): RegisterRow => ({ student_id, class_id, class_name: class_id, school_id: 's', term_id, status: 'active', started_at: term_id === 'now' ? '2026-09-10T08:00:00Z' : '2026-05-02T08:00:00Z', ended_at: null, reinstated_at: null, created_by: null, updated_by: null, ...over });
const learner = (name: string, class_id: string | null, standing: any) => [name, { name, class_id, standing }] as const;
const stories = classStories({
  classes: [{ id: 'c1', name: 'Hill · JSS 1', school_id: 's', school: 'Hill', open: true, teacher_id: 't2', created_at: '2026-04-30T08:00:00Z' }],
  terms: [{ id: 'now', label: 'First Term 2026/2027', current: true, start: '2026-09-01', end: '2026-12-20' }, { id: 'old', label: 'Third Term 2025/2026', current: false, start: '2026-04-30', end: '2026-08-05' }],
  register: [
    row('Ada', 'c1', 'old'), row('Bola', 'c1', 'old', { created_by: 't1' }), row('Chi', 'c1', 'old'), row('Dayo', 'c1', 'old', { status: 'withdrawn', ended_at: '2026-05-06T08:00:00Z', updated_by: 't1' }),
    row('Wrong', 'c1', 'old', { status: 'withdrawn', ended_at: '2026-05-02T08:00:00Z' }),
    row('Ada', 'c1', 'now', { reinstated_at: '2026-11-19T08:00:00Z', updated_by: 't2' }), row('Bola', 'c1', 'now'), row('New', 'c1', 'now', { created_by: 'New' }),
    row('Chi', 'c1', 'now', { status: 'withdrawn', ended_at: '2026-10-01T08:00:00Z', updated_by: 'a' }), row('Chi', 'c2', 'now'),
  ],
  learners: new Map([learner('Ada', 'c1', 'confirmed_current'), learner('Bola', 'c1', 'carryover_unconfirmed'), learner('Chi', 'c2', 'confirmed_current'), learner('Dayo', null, 'withdrawn'), learner('Wrong', null, 'withdrawn'), learner('New', 'c1', 'confirmed_current')]),
  reports: [{ student_id: 'Ada', class_id: 'c1', term_id: 'old', teacher_id: 't1', is_published: true }, { student_id: 'Ada', class_id: 'c1', term_id: 'now', teacher_id: 't2', is_published: false }],
  marks: [], staff: new Map([['t1', { name: 'Tunde', role: 'teacher' }], ['t2', { name: 'Ngozi', role: 'teacher' }], ['a', { name: 'The office', role: 'admin' }], ['New', { name: 'New', role: 'student' }]]),
  classNames: new Map([['c2', 'Hill · JSS 2']]),
  audit: [{ action: 'class.teacher_changed', class_id: 'c1', at: '2026-09-02T08:00:00Z', actor: null, from: 't1', to: 't2' }, { action: 'class.teacher_changed', class_id: 'c1', at: '2026-09-02T08:00:01Z', actor: 'a', from: 't1', to: 't2' }],
});
const [now, old] = stories[0].terms;

describe('a class, term by term', () => {
  it('tells a true name from one that was only carried over', () => {
    expect([now.sure, now.unsure, now.moved, now.left]).toEqual([2, 1, 1, 0]);
    expect([old.sure, old.unsure, old.moved, old.left]).toEqual([2, 1, 0, 1]);
    expect(trust(now)).toEqual({ word: '1 of 3 not checked', tone: 'warn' });
    expect(old.learners.some((l) => l.id === 'Wrong')).toBe(false);
  });
  it('says who did it, when, and where a child went', () => {
    expect(now.by).toEqual([{ name: 'Ngozi', n: 1, from: '2026-11-19T08:00:00Z', to: '2026-11-19T08:00:00Z' }]);
    expect(now.learners.find((l) => l.id === 'Chi')?.how).toBe('moved to Hill · JSS 2 on 1 Oct 2026 by The office');
    expect(now.learners.find((l) => l.id === 'New')?.how).toContain('by the system');
    expect(old.learners.find((l) => l.id === 'Ada')?.how).toBe('has a result');
  });
  it('knows the teacher of each term, and one change is told once with who made it', () => {
    expect([taughtBy(stories[0], old), taughtBy(stories[0], now)]).toEqual(['Tunde', 'Ngozi']);
    expect(teacherBefore(stories[0], 'now')).toEqual({ name: 'Tunde', label: 'Third Term 2025/2026' });
    expect(stories[0].changes).toEqual([{ at: '2026-09-02T08:00:00Z', from: 'Tunde', to: 'Ngozi', by: 'The office' }]);
  });
  it('follows the children from one term to the next, each once', () => {
    expect(termTotals(stories, 'now')).toMatchObject({ sure: 2, unsure: 1, classes: 1 });
    expect(between(stories, 'old', 'now')).toEqual({ from: 3, stayed: 1, unsure: 1, gone: 1, fresh: 1 });
  });
});
