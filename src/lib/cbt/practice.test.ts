import { describe, expect, it } from 'vitest';
import { analyzeCbtExamQuestions } from './key-audit';
import { answersAreOut, missedQuestions, mostMissed } from './practice';

const q = (id: string, more = {}) => ({ id, question_text: `What does ${id} do?`, question_type: 'multiple_choice', options: ['one', 'two', 'three', 'four'], correct_answer: 'two', points: 1, order_index: 1, ...more });

describe('practice after a test', () => {
  it('waits until the test is over', () => {
    const now = Date.parse('2026-12-31T12:00:00Z');
    expect(answersAreOut({ is_active: true }, now)).toBe(false);
    expect(answersAreOut({ is_active: true, end_date: '2027-01-05T00:00:00Z' }, now)).toBe(false);
    expect(answersAreOut({ is_active: true, end_date: '2026-12-30T00:00:00Z' }, now)).toBe(true);
    expect(answersAreOut({ is_active: false }, now)).toBe(true);
    expect(answersAreOut({ is_active: true, metadata: { release_answers: true } }, now)).toBe(true);
  });
  it('gives back only what was missed or left empty, and only fair questions', () => {
    const questions = [q('right'), q('wrong'), q('empty'), q('essay', { question_type: 'essay', options: null }),
      q('broken', { correct_answer: 'nine' }), q('left-out', { metadata: { key_policy: { mode: 'exclude' } } }), q('free', { metadata: { key_policy: { mode: 'award_all' } } }),
      q('doubted', { metadata: { answer_doubt: { saved: 'two', says: 'three' } } })];
    const missed = missedQuestions(questions, { right: 'two', wrong: 'one', doubted: 'one' }, 'k1');
    expect(missed.map((row) => row.id)).toEqual(['wrong', 'empty']);
    expect([...missed[0].options].sort()).toEqual(['four', 'one', 'three', 'two']);
  });
  it('has nothing for a paper mark', () => {
    expect(missedQuestions([q('a')], { capture: 'paper', earned: 3, max: 5 }, 'k1')).toEqual([]);
  });
  it('puts the most missed first for the class, and counts an empty answer as missed', () => {
    const questions = [q('easy'), q('hard'), q('some')];
    const wrote = (answers: object) => ({ status: 'passed', answers });
    const audit = analyzeCbtExamQuestions(questions, [
      wrote({ easy: 'two', hard: 'one', some: 'two' }), wrote({ easy: 'two', hard: 'three', some: 'four' }), wrote({ easy: 'two', some: 'two' }), wrote({ easy: 'two', hard: 'two', some: 'two' })]);
    expect(mostMissed(questions, audit).map((row) => [row.question.id, row.missed, row.of])).toEqual([['hard', 3, 4], ['some', 1, 4]]);
  });
});
