import {
  appendixHeaderCells,
  appendixHero,
  buildAppendixCSummaryRows,
  printableAppendixTable,
} from '../appendix';
import { appendixSectionStack, formatTermPeriod } from '../blocks';
import { activityColumns } from '../score-columns';
import { APPENDIX_C_ACCENT, APPENDIX_GRADEBOOK_TINT } from '../tokens';
import type { SchoolReportPdfContext } from '../context';

/**
 * Appendix C — classwork, practical and assignments.
 *
 * Counts a learner as having evidence when ANY component is present, including
 * one carried from a published progress report. Requiring all three would show
 * schools a near-zero evidence figure for a term that was in fact recorded.
 */
export function buildAppendixGradebookSection(ctx: SchoolReportPdfContext): object[] {
  const { snapshot, sortedLearners } = ctx;
  if (!ctx.showSec('appendixGradebook') || sortedLearners.length === 0) return [];
  const activities = activityColumns(sortedLearners);
  if (!activities.length) return [];
  const learnersWithEvidence = sortedLearners.filter(
    (row) =>
      row.gradebook?.classworkScore != null
      || row.gradebook?.practicalScore != null
      || row.gradebook?.assignmentAverage != null,
  ).length;

  return [
    appendixSectionStack(
      appendixHero({
        letter: 'C',
        title: 'Classwork, practical and assignments',
        subtitle: `${formatTermPeriod(snapshot)}. The work learners did in class and at home. Tests, examination and total are in Appendix A.`,
        accent: APPENDIX_C_ACCENT,
        chips: [
          { label: 'With evidence', value: `${learnersWithEvidence}/${sortedLearners.length}` },
          { label: 'Learners', value: String(sortedLearners.length) },
        ],
      }),
      printableAppendixTable(
        [
          appendixHeaderCells(['Learner', ...activities.map((column) => column.heading)]),
          ...buildAppendixCSummaryRows(sortedLearners, activities),
        ],
        ['*', ...activities.map((column) => column.width)],
        APPENDIX_GRADEBOOK_TINT,
        ctx.densityMetrics.appendixRowPadding,
      ),
    ),
  ];
}
