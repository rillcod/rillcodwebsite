import {
  appendixHeaderCells,
  appendixHero,
  printableAppendixTable,
  scorePctCell,
  statusBadgeCell,
} from '../appendix';
import { appendixSectionStack, buildGroupedLearnerTableRows } from '../blocks';
import { formatPersonDisplayName } from '../../display-labels';
import { cleanDisplayText } from '../text';
import { APPENDIX_A_ACCENT, APPENDIX_ROSTER_TINT, INK, MUTED } from '../tokens';
import type { SchoolReportPdfContext } from '../context';

/**
 * Appendix A — learner roster.
 *
 * Rows are grouped by grade and class, which is how a school files them. Exam
 * score falls back to the term average when no exam was recorded, so a learner
 * with coursework but no final paper still appears with a figure rather than a
 * dash that reads as "not assessed".
 */
export function buildAppendixLearnerRosterSection(ctx: SchoolReportPdfContext): object[] {
  const { snapshot, sortedLearners } = ctx;
  if (!ctx.showSec('learnerRoster') || sortedLearners.length === 0) return [];

  const usesHostPapers = sortedLearners.some((row) => Boolean(row.gradebook?.usesHostPapers));
  const rosterAssessedCount = sortedLearners.filter(
    (row) => row.gradebook?.examScore != null || row.averageScore != null,
  ).length;
  const rosterExcellentCount = sortedLearners.filter((row) => row.status === 'Excellent').length;

  const colCount = usesHostPapers ? 9 : 8;
  const learnerRows = sortedLearners.length
    ? buildGroupedLearnerTableRows(sortedLearners, colCount, (row, labels) => {
        const gradebook = row.gradebook;
        const examScore = gradebook?.examScore ?? row.averageScore;
        if (usesHostPapers) {
          return [
            { text: formatPersonDisplayName(row.name), fontSize: 8, bold: true, color: INK },
            { text: labels.gradeLabel, fontSize: 7.5, bold: true, color: INK },
            { text: cleanDisplayText(labels.classLabel), fontSize: 7, color: MUTED },
            gradebook?.firstTestLabel
              ? { text: gradebook.firstTestLabel, fontSize: 7.5, alignment: 'right' as const, color: INK }
              : scorePctCell(gradebook?.firstTestScore),
            gradebook?.secondTestLabel
              ? { text: gradebook.secondTestLabel, fontSize: 7.5, alignment: 'right' as const, color: INK }
              : scorePctCell(gradebook?.secondTestScore),
            gradebook?.examinationLabel
              ? { text: gradebook.examinationLabel, fontSize: 7.5, alignment: 'right' as const, color: INK }
              : scorePctCell(gradebook?.examinationScore ?? gradebook?.theoryScore),
            scorePctCell(examScore, true),
            scorePctCell(row.attendanceRate),
            statusBadgeCell(row.status),
          ];
        }
        return [
          { text: formatPersonDisplayName(row.name), fontSize: 8, bold: true, color: INK },
          { text: labels.gradeLabel, fontSize: 7.5, bold: true, color: INK },
          { text: cleanDisplayText(labels.classLabel), fontSize: 7, color: MUTED },
          scorePctCell(gradebook?.theoryScore),
          scorePctCell(gradebook?.practicalScore),
          scorePctCell(examScore, true),
          scorePctCell(row.attendanceRate),
          statusBadgeCell(row.status),
        ];
      }, APPENDIX_A_ACCENT)
    : [[
        {
          text: 'Learner roster is not included in this report.',
          colSpan: colCount,
          color: MUTED,
          italics: true,
          fontSize: 8,
        },
        ...Array.from({ length: colCount - 1 }, () => ({})),
      ]];

  return [
    appendixSectionStack(
      appendixHero({
        letter: 'A',
        title: 'Learner roster',
        subtitle: usesHostPapers
          ? `${snapshot.period.termLabel}, ${snapshot.period.academicYear}. Official partner school paper scores (First Test, Second Test, and Examination) are shown alongside overall standing and class roll attendance.`
          : `${snapshot.period.termLabel}, ${snapshot.period.academicYear}. Teacher-entered term results remain the primary score source; the gradebook fills only missing results. Attendance uses class rolls first.`,
        accent: APPENDIX_A_ACCENT,
        chips: [
          { label: 'Active learners', value: String(sortedLearners.length) },
          { label: 'Assessed', value: String(rosterAssessedCount) },
          { label: 'Excellent', value: String(rosterExcellentCount) },
        ],
      }),
      printableAppendixTable(
        [
          appendixHeaderCells(
            usesHostPapers
              ? ['Learner', 'Grade', 'Class', '1st Test', '2nd Test', 'Exam', 'Total %', 'Attend', 'Status']
              : ['Learner', 'Grade', 'Class', 'Theory', 'Practical', 'Exam', 'Attend', 'Status'],
          ),
          ...learnerRows,
        ],
        usesHostPapers
          ? ['*', 32, 54, 34, 34, 34, 34, 32, 50]
          : ['*', 34, 64, 30, 30, 30, 34, 54],
        APPENDIX_ROSTER_TINT,
        ctx.densityMetrics.appendixRowPadding,
      ),
    ),
  ];
}
