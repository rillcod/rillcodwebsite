import { scoreCell } from './appendix';
import type { GroupedLearnerRow } from './blocks';
import { INK } from './tokens';

type Gradebook = NonNullable<GroupedLearnerRow['gradebook']>;
type Mark = { label?: string | null; score?: number | null };
export type ScoreColumn = { heading: string; width: number; cell: (row: GroupedLearnerRow) => object };

const present = (mark: Mark) => Boolean(mark.label) || mark.score != null;
const hasOwnTests = (gb: Gradebook) => gb.firstTestScore != null || gb.secondTestScore != null;

function columnsWithMarks(
  learners: readonly GroupedLearnerRow[],
  choices: Array<{ heading: string; width: number; read: (gb: Gradebook) => Mark }>,
): ScoreColumn[] {
  const read = (row: GroupedLearnerRow, pick: (gb: Gradebook) => Mark): Mark => (row.gradebook ? pick(row.gradebook) : {});
  return choices
    .filter((choice) => learners.some((row) => present(read(row, choice.read))))
    .map((choice) => ({
      heading: choice.heading,
      width: choice.width,
      cell: (row) => {
        const mark = read(row, choice.read);
        // A paper keeps the teacher's own mark, such as 15/20.
        return mark.label
          ? { text: mark.label, fontSize: 7.5, alignment: 'right' as const, color: INK }
          : scoreCell(mark.score);
      },
    }));
}

/**
 * Tests and exam, using only the papers this school's teachers entered.
 *
 * Older records hold one figure for all tests, saved as `assessment`, and the exam
 * saved as `theory`. The learner's own report card prints them as Tests and Term
 * Examination, so this report does too. Old and new records can sit side by side.
 */
export function paperColumns(learners: readonly GroupedLearnerRow[]): ScoreColumn[] {
  return columnsWithMarks(learners, [
    { heading: '1st Test', width: 32, read: (gb) => ({ label: gb.firstTestLabel, score: gb.firstTestScore }) },
    { heading: '2nd Test', width: 32, read: (gb) => ({ label: gb.secondTestLabel, score: gb.secondTestScore }) },
    { heading: 'Tests', width: 30, read: (gb) => (hasOwnTests(gb) ? {} : { score: gb.assessmentScore }) },
    { heading: 'Exam', width: 32, read: (gb) => ({ label: gb.examinationLabel, score: gb.examinationScore ?? gb.theoryScore }) },
  ]);
}

/** The work done in class and at home, beside the papers. */
export function activityColumns(learners: readonly GroupedLearnerRow[]): ScoreColumn[] {
  return columnsWithMarks(learners, [
    { heading: 'Classwork', width: 52, read: (gb) => ({ score: gb.classworkScore }) },
    { heading: 'Practical', width: 52, read: (gb) => ({ score: gb.practicalScore }) },
    { heading: 'Assignments', width: 52, read: (gb) => ({ score: gb.assignmentAverage }) },
  ]);
}
