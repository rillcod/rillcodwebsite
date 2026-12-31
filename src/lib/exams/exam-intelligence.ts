import { compactClassDisplayName } from './copy-helpers';

export type ExamLifecycleState = 'live_now' | 'active' | 'scheduled' | 'expired' | 'draft' | 'paper';

/** Answered on paper: printed, and the marks typed in. Such an exam is never opened to learners, and is not a draft. */
export const writtenOnPaper = (exam: any): boolean => exam?.metadata?.sit === 'print' && !exam?.is_active;

export type ExamSmartAlertCode =
  | 'empty_questions'
  | 'expired_but_active'
  | 'missing_class'
  | 'low_avg_check_keys'
  | 'wrong_answers'
  | 'pending_grading';

export interface ExamSmartAlert {
  code: ExamSmartAlertCode;
  tone: 'danger' | 'warning' | 'info';
  label: string;
  actionHref?: string;
  actionLabel?: string;
}

export interface CbtExamIntelligence {
  lifecycle: ExamLifecycleState;
  examType: 'examination' | 'evaluation';
  schoolName: string;
  className: string | null;
  teacherName: string | null;
  subjectName: string | null;
  questionCount: number;
  attemptCount: number;
  liveCount: number;
  submittedCount: number;
  passedCount: number;
  pendingGradingCount: number;
  avgScore: number | null;
  passRate: number | null;
  alerts: ExamSmartAlert[];
  needsAttention: boolean;
}

const SUBMITTED_STATUSES = new Set(['completed', 'passed', 'failed', 'pending_grading']);

export function analyzeCbtExamRow(exam: any, nowMs = Date.now()): CbtExamIntelligence {
  const examType: 'examination' | 'evaluation' =
    exam?.metadata?.exam_type === 'evaluation' ? 'evaluation' : 'examination';

  const rawSchool =
    exam?.schools?.name ??
    (Array.isArray(exam?.schools) ? exam.schools[0]?.name : null) ??
    exam?.school_name ??
    '';
  const schoolName = String(rawSchool).trim() || 'Unassigned School';

  const rawClass =
    exam?.classes?.name ??
    (Array.isArray(exam?.classes) ? exam.classes[0]?.name : null) ??
    exam?.metadata?.target_class_name ??
    '';
  const className = rawClass ? compactClassDisplayName(String(rawClass)) || String(rawClass).trim() : null;

  const teacherName = exam?.creator_name ? String(exam.creator_name).trim() : null;
  const subjectName =
    exam?.courses?.title ??
    exam?.programs?.name ??
    null;

  const sessions: any[] = Array.isArray(exam?.cbt_sessions) ? exam.cbt_sessions : [];
  let liveCount = 0;
  let submittedCount = 0;
  let passedCount = 0;
  let pendingGradingCount = 0;
  let scoreSum = 0;
  let scoreCount = 0;

  for (const s of sessions) {
    const status = String(s?.status ?? '').toLowerCase();
    if (status === 'in_progress') {
      liveCount += 1;
    } else if (SUBMITTED_STATUSES.has(status)) {
      submittedCount += 1;
      if (status === 'passed') passedCount += 1;
      if (status === 'pending_grading') pendingGradingCount += 1;
      // A paper still waiting for marking carries only part of its score, so it is not in the average.
      if (status !== 'pending_grading' && typeof s?.score === 'number' && Number.isFinite(s.score)) {
        scoreSum += s.score;
        scoreCount += 1;
      }
    }
  }

  const avgScore = scoreCount > 0 ? Math.round(scoreSum / scoreCount) : null;
  const gradedCount = submittedCount - pendingGradingCount;
  const passRate = gradedCount > 0 ? Math.round((passedCount / gradedCount) * 100) : null;

  const startMs = exam?.start_date ? new Date(exam.start_date).getTime() : null;
  const endMs = exam?.end_date ? new Date(exam.end_date).getTime() : null;
  const isFutureStart = startMs !== null && Number.isFinite(startMs) && startMs > nowMs;
  const isPastEnd = endMs !== null && Number.isFinite(endMs) && endMs < nowMs;

  let lifecycle: ExamLifecycleState = 'draft';
  if (liveCount > 0) {
    lifecycle = 'live_now';
  } else if (writtenOnPaper(exam)) {
    lifecycle = 'paper';
  } else if (!exam?.is_active) {
    // Closed after learners wrote it is not the same as never opened.
    lifecycle = submittedCount > 0 ? 'expired' : 'draft';
  } else if (isPastEnd) {
    lifecycle = 'expired';
  } else if (isFutureStart) {
    lifecycle = 'scheduled';
  } else {
    lifecycle = 'active';
  }

  const questionCount = Number(exam?.total_questions ?? 0);
  const alerts: ExamSmartAlert[] = [];

  if (questionCount <= 0 && !writtenOnPaper(exam)) {
    alerts.push({
      code: 'empty_questions',
      tone: 'danger',
      label: 'It has no questions yet.',
      actionHref: `/dashboard/cbt/${exam.id}/edit`,
      actionLabel: 'Add questions',
    });
  }

  if (exam?.is_active && isPastEnd) {
    alerts.push({
      code: 'expired_but_active',
      tone: 'warning',
      label: 'The last day has passed, so learners cannot open it.',
      actionHref: `/dashboard/cbt/${exam.id}/edit`,
      actionLabel: 'Change the date',
    });
  }

  if (exam?.metadata?.result_eligible !== false && !exam?.class_id) {
    alerts.push({
      code: 'missing_class',
      tone: 'warning',
      label: 'No class chosen yet. Choose one so the marks reach the results.',
      actionHref: `/dashboard/cbt/${exam.id}/edit`,
      actionLabel: 'Choose the class',
    });
  }

  if (pendingGradingCount > 0) {
    alerts.push({
      code: 'pending_grading',
      tone: 'info',
      label: `${pendingGradingCount} paper${pendingGradingCount === 1 ? '' : 's'} waiting for you to mark the written answers.`,
      actionHref: '/dashboard/grades',
      actionLabel: 'Mark work',
    });
  }

  const doubtful = Number(exam?.doubtful_answers ?? 0);
  if (doubtful > 0) {
    alerts.unshift({
      code: 'wrong_answers',
      tone: 'danger',
      label: `${doubtful} question${doubtful === 1 ? '' : 's'} may have a wrong answer saved. Learners may have been marked wrong.`,
      actionHref: `/dashboard/cbt/${exam.id}?fix=1`,
      actionLabel: 'Correct the answers',
    });
  } else if (!writtenOnPaper(exam) && scoreCount >= 3 && avgScore !== null && avgScore < 40) {
    alerts.push({
      code: 'low_avg_check_keys',
      tone: 'danger',
      label: `The class average is very low (${avgScore}% for ${scoreCount} learners). Please check that the saved answers are right.`,
      actionHref: `/dashboard/cbt/${exam.id}?fix=1`,
      actionLabel: 'Check the answers',
    });
  }

  const needsAttention = alerts.some((a) => a.tone === 'danger' || a.tone === 'warning');

  return {
    lifecycle,
    examType,
    schoolName,
    className,
    teacherName,
    subjectName,
    questionCount,
    attemptCount: sessions.length,
    liveCount,
    submittedCount,
    passedCount,
    pendingGradingCount,
    avgScore,
    passRate,
    alerts,
    needsAttention,
  };
}

export interface SchoolExamGroup<T> {
  schoolName: string;
  items: T[];
}

export function groupExamsBySchool<T>(
  items: readonly T[],
  getSchoolName: (item: T) => string,
): SchoolExamGroup<T>[] {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = getSchoolName(item).trim() || 'Unassigned School';
    const bucket = map.get(key);
    if (bucket) bucket.push(item);
    else map.set(key, [item]);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => {
      if (a === 'Unassigned School') return 1;
      if (b === 'Unassigned School') return -1;
      return a.localeCompare(b);
    })
    .map(([schoolName, groupedItems]) => ({
      schoolName,
      items: groupedItems,
    }));
}
