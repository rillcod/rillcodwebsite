import { describe, expect, it } from 'vitest';
import type { GroupedLearnerRow } from './blocks';
import { activityColumns, paperColumns } from './score-columns';

const learner = (gradebook: object | null) => ({ id: 'x', name: 'X', gradebook }) as unknown as GroupedLearnerRow;
const older = learner({ theoryScore: 70, assessmentScore: 60, practicalScore: 95 });
const papers = learner({ firstTestLabel: '15/20', firstTestScore: 75, secondTestLabel: '10/20', secondTestScore: 50, examinationLabel: '40/60', examinationScore: 66.7, assessmentScore: 62.5, theoryScore: 66.7 });
const oneTest = learner({ firstTestLabel: '30/40', firstTestScore: 75, examinationLabel: '40/60', examinationScore: 66.7 });
const headings = (rows: GroupedLearnerRow[]) => paperColumns(rows).map((column) => column.heading);
const cells = (row: GroupedLearnerRow, rows: GroupedLearnerRow[]) => paperColumns(rows).map((column) => (column.cell(row) as { text: string }).text);

describe('score columns follow what was entered', () => {
  it('prints older records as Tests and Exam', () => {
    expect(headings([older])).toEqual(['Tests', 'Exam']);
    expect(cells(older, [older])).toEqual(['60', '70']);
  });

  it('prints test, test and exam, and drops a paper nobody sat', () => {
    expect(headings([papers])).toEqual(['1st Test', '2nd Test', 'Exam']);
    expect(headings([oneTest])).toEqual(['1st Test', 'Exam']);
  });

  it('loses no mark when old and new records are mixed', () => {
    const mixed = [older, papers];
    expect(headings(mixed)).toEqual(['1st Test', '2nd Test', 'Tests', 'Exam']);
    expect(cells(older, mixed)).toEqual(['—', '—', '60', '70']);
    expect(cells(papers, mixed)).toEqual(['15/20', '10/20', '—', '40/60']);
  });

  it('shows only the activities that were scored', () => {
    expect(activityColumns([older]).map((column) => column.heading)).toEqual(['Practical']);
    expect(activityColumns([learner(null)])).toEqual([]);
  });
});
