import {
  cbtAnswerMatchesOption,
  getCbtQuestionKeyPolicy,
  isCbtAnswerCorrect,
  isManualCbtQuestion,
  normalizeCbtAnswer,
  type CbtGradeQuestion,
  type CbtQuestionKeyPolicyMode,
} from './grading';
import { normalizeCbtOptions, OPT_LABELS } from './print-utils';
import { isPaperCaptureAnswers } from './paper-capture';

export type CbtQuestionAnomalyKind = 'broken_key' | 'likely_wrong_key' | 'duplicate_options';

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
  submittedSessionCount: number;
}

const SUBMITTED_STATUSES = new Set(['completed', 'passed', 'failed', 'pending_grading']);

/**
 * Analyzes every objective question in a CBT exam against submitted student answers
 * to automatically spot broken answer keys, duplicate options, and suspicious keys
 * where most students chose a different option.
 */
export function analyzeCbtExamQuestions(
  questions: CbtGradeQuestion[],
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

  for (const q of questions) {
    const policy = getCbtQuestionKeyPolicy(q);
    const policyMode: CbtQuestionKeyPolicyMode = policy.mode ?? 'single';
    const isManual = isManualCbtQuestion(q);
    const options = isManual ? [] : normalizeCbtOptions(q.options, q.question_type);
    const acceptedList = policy.mode === 'multi' && Array.isArray(policy.accepted_answers)
      ? policy.accepted_answers
      : [];

    const anomalies: CbtQuestionAnomalyKind[] = [];

    // 1. Structural checks for objective questions
    if (!isManual && options.length >= 2) {
      const normSet = new Set(options.map((opt) => normalizeCbtAnswer(opt)).filter(Boolean));
      if (normSet.size < options.length) {
        anomalies.push('duplicate_options');
        duplicateOptionsCount += 1;
      }

      if (policyMode !== 'award_all' && policyMode !== 'exclude') {
        const keyMatchesSomeOption = options.some((opt, idx) =>
          cbtAnswerMatchesOption(opt, idx, q.correct_answer),
        );
        if (!keyMatchesSomeOption) {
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
        const matchedIdx = options.findIndex((opt, idx) => cbtAnswerMatchesOption(opt, idx, rawAns));
        if (matchedIdx >= 0) {
          optionCounts[matchedIdx] += 1;
        }
      }
    }

    const correctPct = totalResponses > 0 ? Math.round((correctCount / totalResponses) * 100) : null;

    const optionStats: CbtOptionDistributionRow[] = options.map((opt, idx) => {
      const count = optionCounts[idx] ?? 0;
      const pct = totalResponses > 0 ? Math.round((count / totalResponses) * 100) : 0;
      const isCurrentKey = cbtAnswerMatchesOption(opt, idx, q.correct_answer);
      const isAcceptedAlt = acceptedList.some((alt) => cbtAnswerMatchesOption(opt, idx, alt));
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

    // 3. Suspicious key detection: when >= 2 students answered, < 40% got it right,
    //    and a non-key option was picked by at least 40% (and strictly more than the marked key).
    let suggestedOption: string | null = null;
    let suggestedOptionLabel: string | null = null;
    let suggestedOptionPct: number | null = null;

    if (
      !isManual &&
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
    if (anomalies.includes('broken_key')) {
      summary = 'Saved answer key does not match any of the options — students cannot be marked right until fixed.';
    } else if (anomalies.includes('likely_wrong_key') && suggestedOptionLabel && suggestedOptionPct !== null) {
      summary = `Only ${correctPct}% got this right, while ${suggestedOptionPct}% of students chose Option ${suggestedOptionLabel}. Check if the answer key is wrong.`;
    } else if (anomalies.includes('duplicate_options')) {
      summary = 'Two options have the exact same text — consider accepting both or awarding full marks.';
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
    submittedSessionCount: validSessions.length,
  };
}
