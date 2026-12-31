import {
  cbtKeyPlaces,
  cbtOptionPlaces,
  getCbtQuestionKeyPolicy,
  isCbtAnswerCorrect,
  isManualCbtQuestion,
  type CbtGradeQuestion,
  type CbtQuestionKeyPolicyMode,
} from './grading';
import { normalizeCbtOptions, OPT_LABELS } from './print-utils';
import { isPaperCaptureAnswers } from './paper-capture';
import { isOnlyHeading, isTaskList } from './question-check';

export type CbtQuestionAnomalyKind = 'broken_key' | 'likely_wrong_key' | 'duplicate_options' | 'not_a_question';

export interface CbtOptionDistributionRow {
  index: number;
  label: string;
  option: string;
  count: number;
  pct: number;
  isCurrentKey: boolean;
  isAcceptedAlt: boolean;
}

export interface CbtQuestionAuditItem {
  questionId: string;
  policyMode: CbtQuestionKeyPolicyMode;
  totalResponses: number;
  correctCount: number;
  correctPct: number | null;
  optionStats: CbtOptionDistributionRow[];
  anomalies: CbtQuestionAnomalyKind[];
  suggestedOption: string | null;
  suggestedOptionLabel: string | null;
  suggestedOptionPct: number | null;
  summary: string | null;
}

export interface CbtExamAuditReport {
  byQuestionId: Record<string, CbtQuestionAuditItem>;
  flaggedQuestionIds: string[];
  flaggedCount: number;
  brokenKeyCount: number;
  likelyWrongKeyCount: number;
  duplicateOptionsCount: number;
  notQuestionCount: number;
  submittedSessionCount: number;
}

const SUBMITTED_STATUSES = new Set(['completed', 'passed', 'failed', 'pending_grading']);

/**
 * Analyzes every objective question in a CBT exam against submitted student answers
 * to automatically spot broken answer keys, duplicate options, and suspicious keys
 * where most students chose a different option.
 */
export function analyzeCbtExamQuestions(
  questions: (CbtGradeQuestion & { question_text?: string | null })[],
  sessions: Array<{ status?: string | null; answers?: unknown }>,
): CbtExamAuditReport {
  const validSessions = sessions.filter((s) => {
    const status = String(s.status ?? '').toLowerCase();
    if (!SUBMITTED_STATUSES.has(status)) return false;
    if (isPaperCaptureAnswers(s.answers)) return false;
    return true;
  });

  const byQuestionId: Record<string, CbtQuestionAuditItem> = {};
  const flaggedQuestionIds: string[] = [];
  let brokenKeyCount = 0;
  let likelyWrongKeyCount = 0;
  let duplicateOptionsCount = 0;
  let notQuestionCount = 0;

  for (const q of questions) {
    const policy = getCbtQuestionKeyPolicy(q);
    const policyMode: CbtQuestionKeyPolicyMode = policy.mode ?? 'single';
    const isManual = isManualCbtQuestion(q);
    const options = isManual ? [] : normalizeCbtOptions(q.options, q.question_type);
    const keyPlaces = cbtKeyPlaces(q, options);
    const mainPlaces = cbtOptionPlaces(options, q.correct_answer);

    const anomalies: CbtQuestionAnomalyKind[] = [];

    // An instruction, or the parts of a written question set as choices. Nobody can answer it, so it only takes marks away.
    const notQuestion = policyMode !== 'exclude' && policyMode !== 'award_all' && (isOnlyHeading(q) || isTaskList(q));
    if (notQuestion) {
      anomalies.push('not_a_question');
      notQuestionCount += 1;
    }

    // 1. Structural checks for objective questions
    if (!notQuestion && !isManual && options.length >= 2) {
      const normSet = new Set(options.map((opt) => opt.replace(/\s+/g, ' ').trim()));
      if (normSet.size < options.length && q.metadata?.answer_by !== 'person') {
        anomalies.push('duplicate_options');
        duplicateOptionsCount += 1;
      }

      if (policyMode !== 'award_all' && policyMode !== 'exclude') {
        if (!keyPlaces.length) {
          anomalies.push('broken_key');
          brokenKeyCount += 1;
        }
      }
    }

    // 2. Response distribution across submitted sessions
    const optionCounts = options.map(() => 0);
    let totalResponses = 0;
    let correctCount = 0;

    for (const s of validSessions) {
      const answersObj =
        s.answers && typeof s.answers === 'object' && !Array.isArray(s.answers)
          ? (s.answers as Record<string, unknown>)
          : {};
      const rawAns = answersObj[q.id];
      if (rawAns === undefined || rawAns === null || String(rawAns).trim() === '') continue;
      totalResponses += 1;

      if (!isManual && isCbtAnswerCorrect(q, rawAns)) {
        correctCount += 1;
      }

      if (options.length > 0) {
        const matchedIdx = cbtOptionPlaces(options, rawAns)[0];
        if (matchedIdx !== undefined) {
          optionCounts[matchedIdx] += 1;
        }
      }
    }

    const correctPct = totalResponses > 0 ? Math.round((correctCount / totalResponses) * 100) : null;

    const optionStats: CbtOptionDistributionRow[] = options.map((opt, idx) => {
      const count = optionCounts[idx] ?? 0;
      const pct = totalResponses > 0 ? Math.round((count / totalResponses) * 100) : 0;
      const isCurrentKey = mainPlaces.includes(idx);
      const isAcceptedAlt = !isCurrentKey && keyPlaces.includes(idx);
      return {
        index: idx,
        label: OPT_LABELS[idx] ?? String(idx + 1),
        option: opt,
        count,
        pct,
        isCurrentKey,
        isAcceptedAlt,
      };
    });

    // An answer a person set, or that was worked out and found right, is not doubted again while it stays the same.
    const saved = String(q.correct_answer ?? '');
    const settled = q.metadata?.answer_by === 'person' || q.metadata?.answer_right === saved;
    const doubt = !settled && q.metadata?.answer_doubt?.saved === saved ? cbtOptionPlaces(options, q.metadata.answer_doubt.says)[0] : undefined;

    // 3. Suspicious key detection: when >= 2 students answered, < 40% got it right,
    //    and a non-key option was picked by at least 40% (and strictly more than the marked key).
    let suggestedOption: string | null = null;
    let suggestedOptionLabel: string | null = null;
    let suggestedOptionPct: number | null = null;

    if (doubt !== undefined && !notQuestion && !keyPlaces.includes(doubt) && policyMode !== 'award_all' && policyMode !== 'exclude') {
      if (!anomalies.includes('broken_key')) {
        anomalies.push('likely_wrong_key');
        likelyWrongKeyCount += 1;
      }
      suggestedOption = options[doubt];
      suggestedOptionLabel = OPT_LABELS[doubt];
      suggestedOptionPct = optionStats[doubt].pct;
    } else if (
      !settled &&
      !isManual &&
      !notQuestion &&
      options.length >= 2 &&
      policyMode !== 'award_all' &&
      policyMode !== 'exclude' &&
      totalResponses >= 2 &&
      correctPct !== null &&
      correctPct < 40
    ) {
      const topNonKey = [...optionStats]
        .filter((row) => !row.isCurrentKey && !row.isAcceptedAlt)
        .sort((a, b) => b.count - a.count)[0];

      if (topNonKey && topNonKey.count > correctCount && topNonKey.pct >= 40) {
        if (!anomalies.includes('broken_key')) {
          anomalies.push('likely_wrong_key');
          likelyWrongKeyCount += 1;
        }
        suggestedOption = topNonKey.option;
        suggestedOptionLabel = topNonKey.label;
        suggestedOptionPct = topNonKey.pct;
      }
    }

    let summary: string | null = null;
    if (notQuestion) {
      summary = 'This is an instruction or a written task, not a question with one answer. Leave it out of the marks.';
    } else if (anomalies.includes('broken_key')) {
      summary = 'The right answer is not one of the choices, so nobody can be marked right.';
    } else if (doubt !== undefined && anomalies.includes('likely_wrong_key')) {
      summary = `The saved answer looks wrong. It was worked out twice and came to ${suggestedOptionLabel}. Please check.`;
    } else if (anomalies.includes('likely_wrong_key') && suggestedOptionLabel && suggestedOptionPct !== null) {
      summary = `Most learners (${suggestedOptionPct}%) chose ${suggestedOptionLabel}, but the saved answer is different. Please check which is right.`;
    } else if (anomalies.includes('duplicate_options')) {
      summary = 'Two choices have the same words. Both are accepted.';
    }

    if (anomalies.length > 0) {
      flaggedQuestionIds.push(q.id);
    }

    byQuestionId[q.id] = {
      questionId: q.id,
      policyMode,
      totalResponses,
      correctCount,
      correctPct,
      optionStats,
      anomalies,
      suggestedOption,
      suggestedOptionLabel,
      suggestedOptionPct,
      summary,
    };
  }

  return {
    byQuestionId,
    flaggedQuestionIds,
    flaggedCount: flaggedQuestionIds.length,
    brokenKeyCount,
    likelyWrongKeyCount,
    duplicateOptionsCount,
    notQuestionCount,
    submittedSessionCount: validSessions.length,
  };
}
