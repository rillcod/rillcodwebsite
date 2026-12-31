import { describe, expect, it } from 'vitest';
import { examInsight, loadLearningInsights } from './learning-insights';

const question = (id: string, answer: string) => ({ id, exam_id: 'e', question_text: `<b>Ask ${id}</b>`, question_type: 'multiple_choice', options: ['one', 'two', 'three'], correct_answer: answer, points: 1 });
const questions = [question('q1', 'one'), question('q2', 'two')];
const sat = (id: string, answers: any, more: any = {}) => ({ id, exam_id: 'e', status: 'passed', score: 50, needs_grading: false, answers, ...more });
const sessions = [sat('1', { q1: 'one', q2: 'one' }, { score: 80 }), sat('2', { q1: 'one' }, { score: 40, status: 'failed' }), sat('3', { q1: 'one', q2: 'two' }, { needs_grading: true, status: 'pending_grading', score: 10 }), sat('4', {}, { status: 'in_progress', score: null })];
const exam = { id: 'e', title: 'A test', passing_score: 50, is_active: true, end_date: null, metadata: {} };

describe('what learners found hard', () => {
  it('uses finished marks only and lists the questions missed', () => {
    const row = examInsight(exam, questions, sessions, 'staff');
    expect(row).toMatchObject({ wrote: 3, toMark: 1, finished: 2, average: 60, passed: 1 });
    expect(row.missed).toEqual([{ text: 'Ask q2', missed: 2, of: 3 }]);
  });
  it('keeps an open test from a school until it is closed', () => {
    expect(examInsight(exam, questions, sessions, 'school').missed).toBeNull();
    expect(examInsight({ ...exam, is_active: false }, questions, sessions, 'school').missed).toHaveLength(1);
  });
  it('reads nothing for a teacher without classes, and only their classes otherwise', async () => {
    const asked: any[] = [];
    const db: any = { from: (table: string) => { const q: any = new Proxy({}, { get: (_, k) => k === 'then' ? (ok: any) => Promise.resolve({ data: [], error: null }).then(ok) : (...a: any[]) => { asked.push([table, k, ...a]); return q; } }); return q; } };
    expect((await loadLearningInsights(db, { classIds: [], teacherId: 't', sees: 'staff' }, null)).exams).toEqual([]);
    expect(asked).toContainEqual(['cbt_exams', 'in', 'class_id', []]);
    expect(asked).toContainEqual(['student_progress_reports', 'in', 'class_id', []]);
  });
});
