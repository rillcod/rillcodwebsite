import { cbtKeyPlaces, isCbtAnswerCorrect, isManualCbtQuestion } from './grading';
import { analyzeCbtExamQuestions, type CbtExamAuditReport } from './key-audit';
import { mixForLearner } from './mixed-order';
import { isPaperCaptureAnswers } from './paper-capture';
import { normalizeCbtOptions } from './print-utils';

/** The right answers come out when the test is over: its time has passed, or the teacher closed it. Opening it again hides them. */
export const answersAreOut = (exam: any, now = Date.now()): boolean =>
  exam?.metadata?.release_answers === true || exam?.is_active === false || (!!exam?.end_date && new Date(exam.end_date).getTime() <= now);

/** Practice is only fair on a question with choices and one saved answer nobody doubts. */
const canPractise = (question: any, audit: CbtExamAuditReport) => {
  const row = audit.byQuestionId[question.id];
  return !isManualCbtQuestion(question) && !!row && (row.policyMode === 'single' || row.policyMode === 'multi')
    && !row.anomalies.some((kind) => kind !== 'duplicate_options')
    && normalizeCbtOptions(question.options, question.question_type).length >= 2 && cbtKeyPlaces(question).length > 0;
};

/** What this learner got wrong or left empty, with the choices in a new order so the place is not what they remember. */
export function missedQuestions(questions: any[], answers: Record<string, unknown>, seed: string): any[] {
  if (isPaperCaptureAnswers(answers)) return [];
  const audit = analyzeCbtExamQuestions(questions, []);
  const missed = questions.filter((question) => canPractise(question, audit) && !isCbtAnswerCorrect(question, answers[question.id]));
  const mixed = new Map(mixForLearner(missed, 'practice', seed).map((question) => [question.id, question]));
  return missed.map((question) => mixed.get(question.id));
}

export const MOST_MISSED = 5;

/** The questions most of the class missed, worst first, for going through on the board. A question left empty was missed too. */
export function mostMissed(questions: any[], audit: CbtExamAuditReport): Array<{ question: any; missed: number; of: number }> {
  const of = audit.submittedSessionCount;
  return questions
    .filter((question) => canPractise(question, audit))
    .map((question) => ({ question, missed: of - audit.byQuestionId[question.id].correctCount, of }))
    .filter((row) => row.missed > 0)
    .sort((a, b) => b.missed - a.missed)
    .slice(0, MOST_MISSED);
}
