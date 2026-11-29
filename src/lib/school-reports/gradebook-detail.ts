import {
  averageNullable,
  clampScore,
  extractHostPaperSummary,
  extractResultEntryAttendanceScores,
  mapProgressReportScores,
  parseEngagementMetrics,
  progressReportCourseLabel,
  type StudentProgressReportRow,
} from './progress-report';

export type LearnerAssignmentScore = {
  title: string;
  rawLabel: string;
  percent: number | null;
  source?: 'published_report' | 'class_gradebook';
};

export type LearnerGradebookDetail = {
  theoryScore: number | null;
  practicalScore: number | null;
  examScore: number | null;
  classworkScore: number | null;
  assignmentAverage: number | null;
  assessmentScore: number | null;
  /** Official host-school paper scores when school uses compulsory 3-paper pathway. */
  usesHostPapers?: boolean;
  firstTestScore?: number | null;
  secondTestScore?: number | null;
  examinationScore?: number | null;
  firstTestLabel?: string | null;
  secondTestLabel?: string | null;
  examinationLabel?: string | null;
  hostTotalLabel?: string | null;
  /** Linked attendance % — from session roll or participation_score backfill at snapshot time. */
  attendanceScore: number | null;
  assignments: LearnerAssignmentScore[];
  /** True when assignment/classwork lines came from a published progress report. */
  fromPublishedReport: boolean;
};

export function submissionPercent(row: any): number | null {
  const grade = Number(row.grade);
  const maxPoints = Number(row.assignments?.max_points || 0);
  if (row.grade != null && Number.isFinite(grade)) {
    return maxPoints > 0 ? clampScore((grade / maxPoints) * 100) : clampScore(grade);
  }

  // Legacy weighted_score is a contribution (for example 16 out of a 20-point
  // allocation), not a percentage. Use it only when its original denominator is
  // available; otherwise returning null is safer than publishing a false mark.
  const weighted = Number(row.weighted_score);
  const legacyWeight = Number(row.assignments?.weight || 0);
  if (row.weighted_score != null && Number.isFinite(weighted) && legacyWeight > 0) {
    return clampScore((weighted / legacyWeight) * 100);
  }
  return null;
}

export function formatSubmissionRawLabel(row: any): string {
  const grade = Number(row.grade);
  const maxPoints = Number(row.assignments?.max_points || 0);
  if (row.grade != null && Number.isFinite(grade)) {
    if (maxPoints > 0) return `${grade}/${maxPoints}`;
    return String(grade);
  }
  const weighted = Number(row.weighted_score);
  const legacyWeight = Number(row.assignments?.weight || 0);
  if (row.weighted_score != null && Number.isFinite(weighted) && legacyWeight > 0) {
    return `${weighted}/${legacyWeight} legacy contribution`;
  }
  return 'Not recorded';
}

function assignmentTitle(row: any): string {
  const title = String(row.assignments?.title || '').trim();
  return title || 'Assignment';
}

function publishedComponentRows(sprPool: StudentProgressReportRow[]): LearnerAssignmentScore[] {
  const rows: LearnerAssignmentScore[] = [];
  for (const spr of sprPool) {
    const course = progressReportCourseLabel(spr);
    const prefix = sprPool.length > 1 ? `${course} · ` : '';
    const mapped = mapProgressReportScores(spr);
    if (mapped.classwork != null) {
      rows.push({
        title: `${prefix}Classwork`,
        rawLabel: `${mapped.classwork.toFixed(1)}%`,
        percent: mapped.classwork,
        source: 'published_report',
      });
    }
    if (mapped.assignments != null) {
      rows.push({
        title: `${prefix}Assignments`,
        rawLabel: `${mapped.assignments.toFixed(1)}%`,
        percent: mapped.assignments,
        source: 'published_report',
      });
    }
    if (mapped.assessment != null) {
      rows.push({
        title: `${prefix}Assessment`,
        rawLabel: `${mapped.assessment.toFixed(1)}%`,
        percent: mapped.assessment,
        source: 'published_report',
      });
    }
  }
  return rows;
}

export function buildLearnerGradebookDetail(
  sprPool: StudentProgressReportRow[],
  studentSubmissions: any[],
  linkedAttendanceRate?: number | null,
): LearnerGradebookDetail {
  const mappedScores = sprPool.map((row) => mapProgressReportScores(row));
  const theoryScores = mappedScores.flatMap((row) => (row.theory == null ? [] : [row.theory]));
  const practicalScores = mappedScores.flatMap((row) => (row.practical == null ? [] : [row.practical]));
  const examScores = mappedScores.flatMap((row) => (row.exam == null ? [] : [row.exam]));
  const classworkScores = mappedScores.flatMap((row) => (row.classwork == null ? [] : [row.classwork]));
  const assessmentScores = mappedScores.flatMap((row) => (row.assessment == null ? [] : [row.assessment]));
  const publishedAssignmentScores = mappedScores.flatMap((row) => (row.assignments == null ? [] : [row.assignments]));
  const publishedAttendanceScores = extractResultEntryAttendanceScores(sprPool);

  const submissionAssignments = studentSubmissions
    .map((row) => ({
      title: assignmentTitle(row),
      rawLabel: formatSubmissionRawLabel(row),
      percent: submissionPercent(row),
      sortAt: new Date(row.graded_at || row.submitted_at || 0).getTime(),
      source: 'class_gradebook' as const,
    }))
    .sort((a, b) => a.sortAt - b.sortAt || a.title.localeCompare(b.title))
    .map(({ title, rawLabel, percent, source }) => ({ title, rawLabel, percent, source }));

  const publishedRows = publishedComponentRows(sprPool);
  const assignments = publishedRows.length
    ? [...publishedRows, ...submissionAssignments]
    : submissionAssignments;

  const submissionPercents = submissionAssignments.flatMap((row) => (row.percent == null ? [] : [row.percent]));
  const hostSummary = extractHostPaperSummary(sprPool);

  return {
    theoryScore: averageNullable(theoryScores),
    practicalScore: averageNullable(practicalScores),
    examScore: averageNullable(examScores),
    classworkScore: averageNullable(classworkScores),
    assessmentScore: averageNullable(assessmentScores),
    ...(hostSummary.usesHostPapers
      ? {
          usesHostPapers: true,
          firstTestScore: hostSummary.firstTestPercent,
          secondTestScore: hostSummary.secondTestPercent,
          examinationScore: hostSummary.examinationPercent,
          firstTestLabel: hostSummary.firstTestLabel,
          secondTestLabel: hostSummary.secondTestLabel,
          examinationLabel: hostSummary.examinationLabel,
          hostTotalLabel: hostSummary.totalLabel,
        }
      : {}),
    attendanceScore: linkedAttendanceRate ?? averageNullable(publishedAttendanceScores),
    assignmentAverage: publishedAssignmentScores.length
      ? averageNullable(publishedAssignmentScores)
      : submissionPercents.length
        ? averageNullable(submissionPercents)
        : null,
    assignments,
    fromPublishedReport: publishedRows.length > 0 || hostSummary.usesHostPapers,
  };
}

export function formatAssignmentScoresForPdf(assignments: LearnerAssignmentScore[]): string {
  if (!assignments.length) return 'No graded assignments';
  return assignments
    .map((row) => {
      const pct = row.percent == null ? '' : ` (${row.percent.toFixed(1)}%)`;
      return `${row.title}: ${row.rawLabel}${pct}`;
    })
    .join('; ');
}

export type GradebookSummaryRow = {
  learnerId: string;
  learnerName: string;
  classworkScore: number | null;
  assignmentAverage: number | null;
  assessmentScore: number | null;
};

export function buildGradebookSummarySheet(
  learners: Array<{ id: string; name: string; gradebook?: LearnerGradebookDetail | null }>,
): GradebookSummaryRow[] {
  return learners.map((learner) => {
    const gb = learner.gradebook;
    return {
      learnerId: learner.id,
      learnerName: learner.name,
      classworkScore: gb?.classworkScore ?? null,
      assignmentAverage: gb?.assignmentAverage ?? null,
      assessmentScore: gb?.assessmentScore ?? null,
    };
  });
}

// Re-export for consumers that need engagement parsing without full gradebook build.
export { parseEngagementMetrics } from './progress-report';
