import {
  appendixHeaderCells,
  appendixHero,
  printableAppendixTable,
  attendanceCell,
  scoreCell,
  statusBadgeCell,
} from '../appendix';
import { appendixSectionStack, buildGroupedLearnerTableRows } from '../blocks';
import { formatPersonDisplayName } from '../../display-labels';
import { paperColumns } from '../score-columns';
import { cleanDisplayText } from '../text';
import { APPENDIX_A_ACCENT, APPENDIX_ROSTER_TINT, INK, MUTED } from '../tokens';
import type { SchoolReportPdfContext } from '../context';

/**
 * Appendix A — learner roster.
 *
 * Rows are grouped by grade and class, which is how a school files them. The
 * total falls back to the term average when none was recorded, so a learner
 * with coursework but no final paper still appears with a figure rather than a
 * dash that reads as "not assessed".
 */
export function buildAppendixLearnerRosterSection(ctx: SchoolReportPdfContext): object[] {
  const { snapshot, sortedLearners } = ctx;
  if (!ctx.showSec('learnerRoster') || sortedLearners.length === 0) return [];

  const papers = paperColumns(sortedLearners);
  // Older reports weighed the whole term's work into the total, so it is not tests plus exam.
  const wholeTermTotal = papers.some((column) => column.heading === 'Tests');
  const rosterAssessedCount = sortedLearners.filter(
    (row) => row.gradebook?.examScore != null || row.averageScore != null,
  ).length;
  const rosterExcellentCount = sortedLearners.filter((row) => row.status === 'Excellent').length;

  const colCount = 6 + papers.length;
  const learnerRows = sortedLearners.length
    ? buildGroupedLearnerTableRows(sortedLearners, colCount, (row, labels) => {
        return [
          { text: formatPersonDisplayName(row.name), fontSize: 8, bold: true, color: INK },
          { text: labels.gradeLabel, fontSize: 7.5, bold: true, color: INK },
          { text: cleanDisplayText(labels.classLabel), fontSize: 7, color: MUTED },
          ...papers.map((column) => column.cell(row)),
          scoreCell(row.gradebook?.examScore ?? row.averageScore, true),
          attendanceCell(row.attendanceRate),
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
        subtitle: `${snapshot.period.termLabel}, ${snapshot.period.academicYear}. Tests, examination and total for each learner, with class attendance.${wholeTermTotal ? ' Where tests are one figure, the total also counts classwork, practical, assignments and attendance.' : ''}`,
        accent: APPENDIX_A_ACCENT,
        chips: [
          { label: 'Active learners', value: String(sortedLearners.length) },
          { label: 'Assessed', value: String(rosterAssessedCount) },
          { label: 'Excellent', value: String(rosterExcellentCount) },
        ],
      }),
      printableAppendixTable(
        [
          appendixHeaderCells(['Learner', 'Grade', 'Class', ...papers.map((column) => column.heading), 'Total', 'Attend %', 'Status']),
          ...learnerRows,
        ],
        ['*', 34, papers.length > 3 ? 52 : 64, ...papers.map((column) => column.width), 30, 34, papers.length > 2 ? 48 : 54],
        APPENDIX_ROSTER_TINT,
        ctx.densityMetrics.appendixRowPadding,
      ),
    ),
  ];
}
