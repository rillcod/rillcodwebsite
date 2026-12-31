import { normalizeCbtOptions, OPT_LABELS } from './print-utils';

export type CbtQuestionKeyPolicyMode = 'single' | 'multi' | 'award_all' | 'exclude';

export type CbtQuestionKeyPolicy = {
  mode?: CbtQuestionKeyPolicyMode;
  accepted_answers?: string[];
  note?: string;
  updated_at?: string;
};

export type CbtGradeQuestion = {
  id: string;
  question_type?: string | null;
  options?: unknown;
  correct_answer?: unknown;
  points?: number | null;
  metadata?: any;
};

/**
 * Normalizes a CBT answer or option for fair comparison:
 * - trims whitespace and collapses repeated internal spaces
 * - strips redundant leading option prefixes ("A. ", "B) ", "(c) ")
 * - strips surrounding quotes/backticks and trailing periods/semicolons
 * - case-insensitive
 */
export function normalizeCbtAnswer(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/^(?:option\s+)?(?:\([A-Fa-f]\)|[A-Fa-f][\.\)\:])\s+/i, '')
    .replace(/^[`"'“”‘’]+|[`"'“”‘’]+$/g, '')
    .replace(/[.;]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function getCbtQuestionKeyPolicy(question?: CbtGradeQuestion | null): CbtQuestionKeyPolicy {
  const raw = question?.metadata?.key_policy;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { mode: 'single' };
  }
  const mode = raw.mode;
  const validMode: CbtQuestionKeyPolicyMode =
    mode === 'multi' || mode === 'award_all' || mode === 'exclude' ? mode : 'single';
  const accepted = Array.isArray(raw.accepted_answers)
    ? raw.accepted_answers.map((v: unknown) => String(v ?? '').trim()).filter(Boolean)
    : [];
  return {
    mode: validMode,
    accepted_answers: accepted,
    note: typeof raw.note === 'string' ? raw.note : undefined,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : undefined,
  };
}

export function isCbtQuestionExcluded(question?: CbtGradeQuestion | null): boolean {
  return getCbtQuestionKeyPolicy(question).mode === 'exclude';
}

export function isCbtQuestionAwardAll(question?: CbtGradeQuestion | null): boolean {
  return getCbtQuestionKeyPolicy(question).mode === 'award_all';
}

export function isManualCbtQuestion(questionOrType?: CbtGradeQuestion | string | null): boolean {
  const type = typeof questionOrType === 'string'
    ? questionOrType
    : questionOrType?.question_type;
  return ['essay', 'coding_blocks', 'fill_blank'].includes((type ?? '').toLowerCase());
}

const oneLine = (value: unknown) => String(value ?? '').normalize('NFC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const withoutLetter = (value: unknown) => oneLine(value).replace(/^(?:option\s+)?(?:\([A-Fa-f]\)|[A-Fa-f][.):])\s+/i, '');

/**
 * Which choice an answer means, by its place in the list. The closest reading wins: the very same words first,
 * then the words without a leading "A.", then a looser reading, then the letter, and last the number of the choice.
 * A choice that is itself a number is never read as a place, and "Print" stays apart from "print" when both are offered.
 * Two choices with the same words are the same answer, so both places come back.
 */
export function cbtOptionPlaces(options: readonly string[], raw: unknown): number[] {
  const answer = oneLine(raw);
  if (!answer) return [];
  for (const read of [oneLine, withoutLetter, normalizeCbtAnswer]) {
    const wanted = read(raw);
    if (!wanted) continue;
    const found = options.flatMap((option, i) => (read(option) === wanted ? [i] : []));
    if (found.length) return found;
  }
  const letter = /^(?:option\s+)?\(?([A-Fa-f])[.):]?\)?$/i.exec(answer)?.[1];
  const place = letter
    ? OPT_LABELS.findIndex((label) => label.toLowerCase() === letter.toLowerCase())
    : /^[1-9]$/.test(answer) && !options.some((option) => /^[\d\s.,+*/=%-]+$/.test(withoutLetter(option))) ? Number(answer) - 1 : -1;
  return place >= 0 && place < options.length ? [place] : [];
}

/** The choices that earn the mark, by their place in the list. */
export function cbtKeyPlaces(question: CbtGradeQuestion, options = normalizeCbtOptions(question.options, question.question_type)): number[] {
  const policy = getCbtQuestionKeyPolicy(question);
  const keys = [question.correct_answer, ...(policy.mode === 'multi' ? policy.accepted_answers ?? [] : [])];
  return [...new Set(keys.flatMap((key) => cbtOptionPlaces(options, key)))];
}

function matchesSingleExpectedAnswer(
  question: CbtGradeQuestion,
  expectedRaw: unknown,
  rawAnswer: unknown,
): boolean {
  const options = normalizeCbtOptions(question.options, question.question_type);
  if (options.length) {
    const right = cbtOptionPlaces(options, expectedRaw);
    if (right.length) return cbtOptionPlaces(options, rawAnswer).some((place) => right.includes(place));
  }
  const answer = normalizeCbtAnswer(rawAnswer);
  return !!answer && answer === normalizeCbtAnswer(expectedRaw);
}

export function isCbtAnswerCorrect(question: CbtGradeQuestion, rawAnswer: unknown): boolean {
  const policy = getCbtQuestionKeyPolicy(question);
  if (policy.mode === 'exclude') return false;
  if (policy.mode === 'award_all') return true;

  if (matchesSingleExpectedAnswer(question, question.correct_answer, rawAnswer)) {
    return true;
  }

  if (policy.mode === 'multi' && Array.isArray(policy.accepted_answers)) {
    for (const alt of policy.accepted_answers) {
      if (matchesSingleExpectedAnswer(question, alt, rawAnswer)) {
        return true;
      }
    }
  }

  return false;
}

export function gradeCbtSubmission(
  exam: any,
  questions: CbtGradeQuestion[],
  answers: Record<string, unknown>,
) {
  return gradeCbtWithManualScores(exam, questions, answers, {});
}

/** One score engine for CBT submission, teacher preview, re-grading, and final manual review. */
export function gradeCbtWithManualScores(
  exam: any,
  questions: CbtGradeQuestion[],
  answers: Record<string, unknown>,
  rawManualScores: Record<string, unknown>,
) {
  const activeQuestions = questions.filter((q) => !isCbtQuestionExcluded(q));
  const excludedCount = questions.length - activeQuestions.length;
  const awardAllCount = activeQuestions.filter((q) => isCbtQuestionAwardAll(q)).length;

  const manualQuestions = activeQuestions.filter((q) => isManualCbtQuestion(q) && !isCbtQuestionAwardAll(q));
  const autoQuestions = activeQuestions.filter((q) => !isManualCbtQuestion(q) || isCbtQuestionAwardAll(q));

  const manualScores: Record<string, number | null> = {};
  for (const question of manualQuestions) {
    const raw = rawManualScores[question.id];
    const max = Math.max(0, Number(question.points ?? 0));
    const parsed = raw === null || raw === undefined || raw === '' ? null : Number(raw);
    manualScores[question.id] = parsed === null || !Number.isFinite(parsed)
      ? null
      : Math.max(0, Math.min(max, parsed));
  }

  const totalPoints = activeQuestions.reduce((sum, q) => sum + Number(q.points ?? 0), 0);
  const sectionWeights: Record<string, number> = exam?.metadata?.section_weights ?? {};
  const hasWeights = Object.values(sectionWeights).some((w: any) => Number(w) > 0);

  let correct = 0;
  for (const q of autoQuestions) {
    if (isCbtAnswerCorrect(q, answers[q.id])) {
      correct++;
    }
  }

  const earnedForQuestion = (question: CbtGradeQuestion): number => {
    if (isCbtQuestionExcluded(question)) return 0;
    if (isCbtQuestionAwardAll(question)) return Number(question.points ?? 0);
    if (isManualCbtQuestion(question)) return Number(manualScores[question.id] ?? 0);
    return isCbtAnswerCorrect(question, answers[question.id]) ? Number(question.points ?? 0) : 0;
  };
  const earnedPoints = activeQuestions.reduce((sum, q) => sum + earnedForQuestion(q), 0);

  let score = 0;
  if (hasWeights) {
    const sections = ['objective', 'subjective', 'practical'] as const;
    const activeWeightTotal = sections.reduce((sum, section) => {
      const sectionQuestions = activeQuestions.filter((q) => (q.metadata?.section ?? 'objective') === section);
      const weight = Number(sectionWeights[section] ?? 0);
      return sectionQuestions.length > 0 && weight > 0 ? sum + weight : sum;
    }, 0);

    for (const section of sections) {
      const sectionQuestions = activeQuestions.filter((q) => (q.metadata?.section ?? 'objective') === section);
      const sectionWeight = Number(sectionWeights[section] ?? 0);
      if (sectionQuestions.length === 0 || sectionWeight <= 0) continue;

      const sectionTotal = sectionQuestions.reduce((sum, q) => sum + Number(q.points ?? 0), 0);
      const sectionEarned = sectionQuestions.reduce((sum, q) => sum + earnedForQuestion(q), 0);
      const normalizedWeight = activeWeightTotal > 0 ? (sectionWeight / activeWeightTotal) * 100 : sectionWeight;
      score += sectionTotal > 0 ? (sectionEarned / sectionTotal) * normalizedWeight : 0;
    }
    score = Math.round(score);
  } else {
    score = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;
  }

  const needsGrading = Object.values(manualScores).some((value) => value === null);
  const passed = score >= Number(exam?.passing_score ?? 70);
  return {
    score,
    correct,
    needsGrading,
    earnedPoints,
    totalPoints,
    manualQuestionCount: manualQuestions.length,
    excludedCount,
    awardAllCount,
    status: needsGrading ? 'pending_grading' : (passed ? 'passed' : 'failed'),
    manualScores,
  };
}
