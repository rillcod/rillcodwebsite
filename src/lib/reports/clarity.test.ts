import { describe, expect, it } from 'vitest';
import { learningHabitBand, splitReportMetrics } from './clarity';
import { deriveProgressReportResult } from './score';
import { assignmentGradingAlignment, buildAssignmentEntrySuggestion } from '@/lib/assignments/predictive-entry';

describe('report clarity & assignment grading alignment', () => {
  it('separates academic performance items from attendance habits', () => {
    const items = [
      { key: 'theory' as const, label: 'Examination', value: 80 },
      { key: 'assessment' as const, label: 'Test / CA', value: 75 },
      { key: 'practical' as const, label: 'Practical / Projects', value: 85 },
      { key: 'assignments' as const, label: 'Assignments', value: 78 },
      { key: 'classwork' as const, label: 'Classwork', value: 82 },
      { key: 'attendance' as const, label: 'Attendance', value: 92 },
    ];
    const { academic, habits } = splitReportMetrics(items);
    expect(academic.map((a) => a.key)).toEqual(['theory', 'assessment', 'practical', 'assignments', 'classwork']);
    expect(habits.map((h) => h.key)).toEqual(['attendance']);
  });

  it('maps numeric habit scores to plain-English parent bands', () => {
    expect(learningHabitBand(92).label).toBe('Excellent');
    expect(learningHabitBand(74).label).toBe('Very Good');
    expect(learningHabitBand(60).label).toBe('Good');
    expect(learningHabitBand(45).label).toBe('Fair');
    expect(learningHabitBand(30).label).toBe('Needs Support');
  });

  it('aligns classwork, homework, projects, quizzes, and exams to exact report card buckets', () => {
    expect(assignmentGradingAlignment('classwork').reportBucket).toBe('classwork');
    expect(assignmentGradingAlignment('homework').reportBucket).toBe('assignments');
    expect(assignmentGradingAlignment('project').reportBucket).toBe('practical');
    expect(assignmentGradingAlignment('quiz').reportBucket).toBe('assessment');
    expect(assignmentGradingAlignment('exam').reportBucket).toBe('theory');
    const suggestion = buildAssignmentEntrySuggestion('classwork');
    expect(suggestion.maxPoints).toBe(20);
    expect(assignmentGradingAlignment('classwork').reportBucket).toBe('classwork');
  });

  it('keeps attendance as a habit indicator without diluting academic scores when academicOnly is enabled', () => {
    const result = deriveProgressReportResult(
      {
        theory_score: 87,
        practical_score: null,
        attendance_score: null,
        participation_score: 40, // low attendance habit should not drag down the 87 academic score
        engagement_metrics: { classwork_score: null, assessment_score: null },
      },
      undefined,
      { academicOnly: true },
    );
    expect(result.overallScore).toBe(87);
    expect(result.overallGrade).toBe('A1');
    expect(result.activeComponents).toEqual(['theory']);
  });
});
