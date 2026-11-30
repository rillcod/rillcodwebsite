import { describe, expect, it } from 'vitest';
import { analyzeCbtExamQuestions } from './key-audit';
import { resolveMcqAnswerToOption } from './question-bank-catalog';

describe('CBT answer-key audit & resolver safety', () => {
  it('never hijacks English prose starting with "A " or "C " into Option A or Option C', () => {
    const options = ['Keyboard', 'Monitor', 'Compiler', 'Mouse'];
    // "A compiler translates code" must NOT map to Option A ("Keyboard")!
    expect(resolveMcqAnswerToOption('A compiler translates code', options)).toBe('Compiler');
    // Unrelated sentence starting with "A " should not silently fall back to Option A
    expect(resolveMcqAnswerToOption('A device that stores energy', options)).toBe('A device that stores energy');
    // Explicit option labels still resolve accurately
    expect(resolveMcqAnswerToOption('Option C', options)).toBe('Compiler');
    expect(resolveMcqAnswerToOption('Answer: B', options)).toBe('Monitor');
    expect(resolveMcqAnswerToOption('C) Compiler', options)).toBe('Compiler');
    expect(resolveMcqAnswerToOption('D', options)).toBe('Mouse');
  });

  it('flags broken keys and likely wrong keys where most students picked another option', () => {
    const questions = [
      {
        id: 'q-broken',
        question_type: 'multiple_choice',
        options: ['RAM', 'ROM', 'CPU', 'SSD'],
        correct_answer: 'Hard Disk', // matches no option!
        points: 5,
      },
      {
        id: 'q-wrong-key',
        question_type: 'multiple_choice',
        options: ['4', '6', '8', '10'],
        correct_answer: '4', // wrong key — 2 ** 3 is 8 (Option C)!
        points: 5,
      },
    ];
    const sessions = [
      { status: 'failed', answers: { 'q-broken': 'CPU', 'q-wrong-key': '8' } },
      { status: 'failed', answers: { 'q-broken': 'CPU', 'q-wrong-key': '8' } },
      { status: 'failed', answers: { 'q-broken': 'RAM', 'q-wrong-key': '8' } },
      { status: 'passed', answers: { 'q-broken': 'CPU', 'q-wrong-key': '4' } },
    ];

    const report = analyzeCbtExamQuestions(questions, sessions);
    expect(report.brokenKeyCount).toBe(1);
    expect(report.likelyWrongKeyCount).toBe(1);
    expect(report.flaggedCount).toBe(2);

    const wrongAudit = report.byQuestionId['q-wrong-key'];
    expect(wrongAudit.anomalies).toContain('likely_wrong_key');
    expect(wrongAudit.suggestedOption).toBe('8');
    expect(wrongAudit.suggestedOptionLabel).toBe('C');
    expect(wrongAudit.suggestedOptionPct).toBe(75);
  });
});
