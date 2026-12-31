import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
import { settleAnswers } from './correct-answers';
import { cbtOptionPlaces, gradeCbtWithManualScores } from './grading';
import { analyzeCbtExamQuestions } from './key-audit';
import { askBeforeOpening, readChoices, secondOpinion } from './second-opinion';

const ask4 = (id: string, right: string, options = ['if', 'for', 'def', 'while'], extra = {}) => ({ id, question_text: `Which word starts ${id}?`, question_type: 'multiple_choice', options, correct_answer: right, points: 1, ...extra });
const sat = (answers: Record<string, string>) => ({ status: 'failed', answers });
const settle = (questions: any[], sittings: any[], opinion: [string, number][], confirmed = false) => settleAnswers(questions, analyzeCbtExamQuestions(questions, sittings), new Map(opinion), confirmed);

describe('which choice an answer names', () => {
  it('reads a number as the choice that says it, not the choice in that place', () => {
    expect(cbtOptionPlaces(['4', '2', '8', '1'], '2')).toEqual([1]);
    expect(cbtOptionPlaces(['red', 'blue'], '2')).toEqual([1]);
  });
  it('keeps apart choices that differ only by a capital letter or a quote', () => {
    expect(cbtOptionPlaces(['Print', 'print'], 'print')).toEqual([1]);
    expect(cbtOptionPlaces(['"name"', 'name'], 'name')).toEqual([1]);
  });
  it('still reads a letter', () => expect(cbtOptionPlaces(['red', 'blue'], 'B')).toEqual([1]));
});

describe('what the system corrects by itself', () => {
  const learners = [sat({ a: 'if' }), sat({ a: 'if' }), sat({ a: 'if' }), sat({ a: 'for' })];
  it('corrects when the worked answer is also what most learners gave', () => {
    expect(settle([ask4('a', 'for')], learners, [['a', 0]]).fixes).toEqual([{ id: 'a', answer: 'if', was: 'for' }]);
  });
  it('asks a person when only one of the two says so', () => {
    expect(settle([ask4('a', 'for')], learners, [['a', 2]])).toMatchObject({ fixes: [], ask: [{ id: 'a', says: 'def' }] });
    expect(settle([ask4('a', 'for')], learners, []).fixes).toEqual([]);
    expect(settle([ask4('a', 'for')], [], [['a', 0]])).toMatchObject({ fixes: [], ask: [{ id: 'a' }] });
  });
  it('never touches an answer a person set', () => {
    expect(settle([ask4('a', 'for', undefined, { metadata: { answer_by: 'person' } })], learners, [['a', 0]])).toEqual({ fixes: [], right: [], ask: [] });
  });
  it('corrects a whole exam whose answers nobody chose, but not one whose answers are right and all first', () => {
    const all = Array.from({ length: 8 }, (_, i) => ask4(`q${i}`, 'if'));
    expect(settle(all, [], all.map((q) => [q.id, 1])).fixes).toHaveLength(8);
    expect(settle(all, [], all.map((q, i) => [q.id, i ? 0 : 1]))).toMatchObject({ fixes: [], ask: [{ id: 'q0' }] });
    expect(settle(all, [], all.map((q) => [q.id, 1]), true).fixes).toEqual([]);
  });
  it('leaves an instruction line out of the marks', () => {
    expect(settle([ask4('a', 'x', undefined, { question_text: 'Answer all questions.', question_type: 'essay', options: null })], [], []).fixes).toEqual([{ id: 'a', leaveOut: true, was: 'x' }]);
  });
});

describe('the second opinion', () => {
  const said = (one: number, two: number) => async (_: string, paper: string) => JSON.stringify({ answers: [{ q: 1, choice: paper.includes('1) if') ? one : two }] });
  it('counts only an answer given both times, with the choices turned round', async () => {
    expect([...(await secondOpinion([ask4('a', 'for')], said(1, 4)))]).toEqual([['a', 0]]);
    expect((await secondOpinion([ask4('a', 'for')], said(1, 1))).size).toBe(0);
    expect((await secondOpinion([ask4('a', 'for')], async () => null)).size).toBe(0);
  });
  it('does not guess about what was said in a lesson', async () => {
    expect((await secondOpinion([ask4('a', 'for', undefined, { question_text: 'What was introduced in Lesson 1?' })], said(1, 4))).size).toBe(0);
  });
  it('never shows the saved answer to the one who works it out', async () => {
    let seen = '';
    await secondOpinion([ask4('a', 'SECRET')], async (rules, paper) => { seen += rules + paper; return null; });
    expect(seen).not.toContain('SECRET');
  });
  it('asks before an exam opens with a wrong answer, and lets it open when the AI is away', async () => {
    expect(await askBeforeOpening([ask4('a', 'for')], said(1, 4))).toContain('Question 1: saved answer "for", but it looks like "if"');
    expect(await askBeforeOpening([ask4('a', 'if')], said(1, 4))).toBeNull();
    expect(await askBeforeOpening([ask4('a', 'for')], async () => null)).toBeNull();
  });
  it('reads nothing out of a broken answer', () => expect(readChoices('{"answers":[').size).toBe(0));
});

it('a corrected answer changes the mark', () => {
  const answers = { a: 'if' };
  expect(gradeCbtWithManualScores({ passing_score: 50 }, [ask4('a', 'for')], answers, {}).score).toBe(0);
  expect(gradeCbtWithManualScores({ passing_score: 50 }, [ask4('a', 'if')], answers, {}).score).toBe(100);
});
