import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { isFinalCbtScore, isInTerm, waitsForMarking } from './final-score';
import { isFiller, isOnlyHeading, isVagueGuide, questionProblem } from './question-check';
import { leftBlank, markError, marksToSave, questionsToMark, quickMarks, shownMark, type MarkingPaper } from './class-marking';

const sync = vi.hoisted(() => vi.fn(async () => ({ action: 'updated' as const })));
vi.mock('@/lib/reports/auto-sync-cbt', () => ({ syncCbtScoreToDraftReport: sync }));
import { cbtDeadlineMs, passScoreToResult } from './finish-sitting';

const read = (file: string) => readFileSync(file, 'utf8');

describe('only a finished score reaches the result', () => {
  it('a paper with written answers still to mark is not finished', () => {
    expect(isFinalCbtScore({ status: 'pending_grading' })).toBe(false);
    expect(isFinalCbtScore({ status: 'passed', needs_grading: true })).toBe(false);
    expect(isFinalCbtScore({ status: 'in_progress' })).toBe(false);
    expect(isFinalCbtScore({ status: 'failed', needs_grading: false })).toBe(true);
    expect(waitsForMarking({ status: 'pending_grading' })).toBe(true);
  });

  it('the door stays shut until marking is done, and for practice exams', async () => {
    await passScoreToResult({}, { user_id: 'u', score: 34, status: 'pending_grading', needs_grading: true }, { id: 'e' });
    await passScoreToResult({}, { user_id: 'u', score: 80, status: 'passed' }, { id: 'e', metadata: { result_eligible: false } });
    expect(sync).not.toHaveBeenCalled();
    await passScoreToResult({}, { user_id: 'u', score: 80, status: 'passed', needs_grading: false }, { id: 'e', course_id: 'c' });
    expect(sync).toHaveBeenCalledWith({}, expect.objectContaining({ studentId: 'u', scorePercent: 80 }));
  });

  it('handing in, marking and re-marking all use the same door', () => {
    for (const file of ['src/app/api/cbt/sessions/route.ts', 'src/app/api/cbt/sessions/[id]/route.ts', 'src/lib/cbt/remark.ts']) {
      expect(read(file)).toContain('passScoreToResult(');
    }
    expect(read('src/app/api/cbt/exams/[id]/regrade/route.ts')).toContain('remarkSittings(');
    expect(read('src/lib/cbt/correct-answers.ts')).toContain('remarkSittings(');
    expect(read('src/app/api/cbt/exams/[id]/regrade/route.ts')).toContain('course_id, term_id');
  });

  it("keeps last term's exam out of this term", () => {
    const term = { id: 't2', start_date: '2026-09-08', end_date: '2026-12-18' };
    expect(isInTerm({ term_id: 't1' }, '2026-10-01', term)).toBe(false);
    expect(isInTerm({ term_id: 't2' }, '2026-01-01', term)).toBe(true);
    expect(isInTerm({ metadata: { term_id: 't2' } }, null, term)).toBe(true);
    expect(isInTerm({}, '2026-07-09T10:00:00Z', term)).toBe(false);
    expect(isInTerm({}, '2026-12-18T15:00:00Z', term)).toBe(true);
    expect(isInTerm({ term_id: 't1' }, null, null)).toBe(true);
  });

  it('the earlier of the time limit and the closing time ends the exam', () => {
    const start = '2026-11-20T10:00:00Z';
    expect(cbtDeadlineMs({ start_time: start }, { duration_minutes: 60, end_date: '2026-11-20T10:30:00Z' })).toBe(Date.parse('2026-11-20T10:30:00Z'));
    expect(cbtDeadlineMs({ start_time: start }, {})).toBeNull();
  });
});

describe('a line that is not a question never becomes one', () => {
  it('finds instructions and stand-ins', () => {
    for (const text of ['Answer all questions.', 'Answer all questions clearly.', '**Section B**', 'Attempt any two', 'Theory questions']) {
      expect(isOnlyHeading({ question_text: text }), text).toBe(true);
    }
    expect(isFiller({ question_text: 'Question 4: Python - choose the best answer.', options: [] })).toBe(true);
    expect(isFiller({ question_text: 'Pick', options: ['Option A', 'Option B'] })).toBe(true);
    expect(isVagueGuide('Award full marks for accurate explanation, correct terminology, and a relevant example.')).toBe(true);
  });

  it('leaves real questions alone', () => {
    for (const text of ['What is tempo?', 'Attempt to divide a number by zero in Python. What happens?', 'Answer the following: what is a loop?', 'Section 3 of the code prints 5. Why?', 'Write a program that prints your name five times.', 'State 3 broadcast blocks.']) {
      expect(isOnlyHeading({ question_text: text }), text).toBe(false);
    }
    expect(questionProblem([{ question_text: 'What is a loop?' }])).toBeNull();
    expect(questionProblem([{ question_text: 'What is a loop?' }, { question_text: 'Answer all questions.' }])).toContain('Question 2');
  });
});

describe('marking a whole class', () => {
  const question = { id: 'q1', question_type: 'essay', points: 10, order_index: 2 };
  const paper: MarkingPaper = { id: 'p', name: 'Ada', answers: { q1: 'A loop repeats.' }, manual_scores: { q1: null, q2: 4 }, grading_version: 1 };

  it('shows only what a person must mark', () => {
    const left = questionsToMark([question, { id: 'm', question_type: 'multiple_choice' }, { id: 'x', question_type: 'essay', metadata: { key_policy: { mode: 'exclude' } } }, { id: 'q0', question_type: 'essay', order_index: 1 }]);
    expect(left.map((q) => q.id)).toEqual(['q0', 'q1']);
  });

  it('gives 0 only when nothing was written, and never guesses a written answer', () => {
    expect(shownMark(paper, 'q1', {})).toBe('');
    expect(marksToSave(paper, question, {})).toBeNull();
    const empty = { ...paper, answers: { q1: '  ' } };
    expect(leftBlank(empty, 'q1')).toBe(true);
    expect(marksToSave(empty, question, {})).toEqual({ q1: 0, q2: 4 });
    expect(leftBlank({ ...paper, answers: { q1: '[Attachment: work.jpg](https://x/y.jpg)' } }, 'q1')).toBe(false);
  });

  it('keeps marks already given for other questions and refuses too many', () => {
    expect(marksToSave(paper, question, { p: { q1: '7' } })).toEqual({ q1: 7, q2: 4 });
    expect(marksToSave(paper, question, { p: { q1: '11' } })).toBeNull();
    expect(markError('11', 10)).toBe('The most is 10.');
    expect(quickMarks(10)).toEqual([0, 5, 10]);
    expect(quickMarks(1)).toEqual([0, 1]);
  });
});
