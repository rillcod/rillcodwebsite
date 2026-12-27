import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const queue = readFileSync(join(ROOT, 'components/grading/MarkingDesk.tsx'), 'utf8');
const paper = readFileSync(join(ROOT, 'components/grading/MarkOneWork.tsx'), 'utf8');
const assignment = readFileSync(join(ROOT, 'app/dashboard/assignments/[id]/page.tsx'), 'utf8');
const scores = readFileSync(join(ROOT, 'app/dashboard/grades/page.tsx'), 'utf8');

describe('unified grading queue rubric workflow', () => {
  it('calculates rubrics with the shared grading policy', () => {
    expect(paper).toContain('gradeAssignmentRubric(rubric, draft.rubric, maxPts)');
    expect(paper).toContain('gradeAssignmentAnswers(questions, sub.answers');
  });

  it('submits criterion evidence through the canonical grading adapter', () => {
    expect(queue).toContain('/api/grading/submissions/${row.id}');
    expect(queue).toContain('expected_version: row.version');
    expect(paper).toContain('rubric_scores: draft.rubric');
  });

  it('keeps direct score entry for non-rubric assessments only', () => {
    expect(paper).toContain('isRubric ? (');
    expect(paper).toContain('Enter a mark from 0 to {maxPts}.');
  });

  it('is the only place assignments are marked', () => {
    for (const page of [assignment, scores]) expect(page).not.toContain('/api/assignment-submissions/');
    expect(assignment).toContain('/dashboard/grades?assignment_id=');
    expect(scores).toContain('submissionId={paper.submissionId}');
  });
});
