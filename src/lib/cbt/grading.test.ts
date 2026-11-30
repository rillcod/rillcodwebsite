import { describe, expect, it } from 'vitest';
import {
  gradeCbtSubmission,
  gradeCbtWithManualScores,
  isCbtAnswerCorrect,
} from './grading';

const objective = {
  id: 'objective-1',
  question_type: 'multiple_choice',
  options: ['Paris', 'Lagos', 'Accra'],
  correct_answer: 'Paris',
  points: 4,
  metadata: { section: 'objective' },
};

const essay = {
  id: 'essay-1',
  question_type: 'essay',
  correct_answer: 'Use the rubric',
  points: 6,
  metadata: { section: 'subjective' },
};

describe('CBT grading source of truth', () => {
  it('normalizes option text, label, and one-based answer formats', () => {
    expect(isCbtAnswerCorrect(objective, 'Paris')).toBe(true);
    expect(isCbtAnswerCorrect(objective, 'A')).toBe(true);
    expect(isCbtAnswerCorrect(objective, '1')).toBe(true);
  });

  it('queues written responses until every manual score exists', () => {
    const result = gradeCbtSubmission(
      { passing_score: 70 },
      [objective, essay],
      { 'objective-1': 'A', 'essay-1': 'Learner response' },
    );
    expect(result.status).toBe('pending_grading');
    expect(result.needsGrading).toBe(true);
    expect(result.manualScores).toEqual({ 'essay-1': null });
  });

  it('clamps manual marks and finalizes through the same calculation', () => {
    const result = gradeCbtWithManualScores(
      { passing_score: 70 },
      [objective, essay],
      { 'objective-1': '1', 'essay-1': 'Learner response' },
      { 'essay-1': 99 },
    );
    expect(result.manualScores['essay-1']).toBe(6);
    expect(result.score).toBe(100);
    expect(result.status).toBe('passed');
    expect(result.needsGrading).toBe(false);
  });

  it('uses configured section weights for objective and written sections', () => {
    const result = gradeCbtWithManualScores(
      { passing_score: 70, metadata: { section_weights: { objective: 40, subjective: 60 } } },
      [objective, essay],
      { 'objective-1': 'wrong', 'essay-1': 'Learner response' },
      { 'essay-1': 6 },
    );
    expect(result.score).toBe(60);
    expect(result.status).toBe('failed');
  });

  it('normalizes option prefixes, extra spaces, quotes, and trailing periods fairly', () => {
    const q = {
      id: 'q-norm',
      question_type: 'multiple_choice',
      options: ['A. `print()`', 'B. input()', 'C. len()'],
      correct_answer: 'print().',
      points: 5,
    };
    expect(isCbtAnswerCorrect(q, 'print()')).toBe(true);
    expect(isCbtAnswerCorrect(q, 'A. `print()`')).toBe(true);
    expect(isCbtAnswerCorrect(q, 'A')).toBe(true);
  });

  it('supports multi-answer, award_all, and exclude fairness key policies without retakes', () => {
    const qMulti = {
      id: 'q-multi',
      question_type: 'multiple_choice',
      options: ['HTML', 'CSS', 'JavaScript', 'SQL'],
      correct_answer: 'HTML',
      points: 5,
      metadata: { key_policy: { mode: 'multi', accepted_answers: ['HTML', 'CSS'] } },
    };
    const qAwardAll = {
      id: 'q-bonus',
      question_type: 'multiple_choice',
      options: ['1', '2', '3', '4'],
      correct_answer: '2',
      points: 5,
      metadata: { key_policy: { mode: 'award_all' } },
    };
    const qExclude = {
      id: 'q-drop',
      question_type: 'multiple_choice',
      options: ['X', 'Y'],
      correct_answer: 'X',
      points: 10,
      metadata: { key_policy: { mode: 'exclude' } },
    };

    expect(isCbtAnswerCorrect(qMulti, 'CSS')).toBe(true);
    expect(isCbtAnswerCorrect(qMulti, 'SQL')).toBe(false);
    expect(isCbtAnswerCorrect(qAwardAll, '4')).toBe(true);

    const res = gradeCbtSubmission(
      { passing_score: 70 },
      [qMulti, qAwardAll, qExclude],
      { 'q-multi': 'CSS', 'q-bonus': '4', 'q-drop': 'Y' },
    );
    expect(res.totalPoints).toBe(10); // excluded 10-pt question dropped from total
    expect(res.earnedPoints).toBe(10); // 5 from multi + 5 from award_all
    expect(res.score).toBe(100);
    expect(res.excludedCount).toBe(1);
    expect(res.awardAllCount).toBe(1);
  });
});
