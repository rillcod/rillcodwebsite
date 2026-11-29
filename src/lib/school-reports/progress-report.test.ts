import { describe, expect, it } from 'vitest';
import {
  extractAttendanceScores,
  extractExamScores,
  extractHostPaperSummary,
  mapProgressReportScores,
  progressReportDedupeKey,
  resolveReportAttendance,
} from './progress-report';

describe('progress-report', () => {
  it('maps legacy DB column names to report semantics', () => {
    expect(
      mapProgressReportScores({
        overall_score: 76,
        participation_score: 91,
        attendance_score: 88,
        theory_score: 72,
        practical_score: 80,
        engagement_metrics: { classwork_score: 84, assessment_score: 79 },
      }),
    ).toEqual({
      exam: 76,
      attendance: 91,
      assignments: 88,
      classwork: 84,
      assessment: 79,
      theory: 72,
      practical: 80,
    });
  });

  it('extracts exam and attendance pools for published learners', () => {
    const rows = [
      { overall_score: 70, participation_score: 80, is_published: true },
      { overall_score: 80, participation_score: 90, is_published: true },
    ];
    expect(extractExamScores(rows)).toEqual([70, 80]);
    expect(extractAttendanceScores(rows)).toEqual([80, 90]);
  });

  it('ignores placeholder 0 attendance when evidence is missing', () => {
    expect(
      extractAttendanceScores([
        { participation_score: 0, engagement_metrics: { attendance_evidence_missing: true } },
        { participation_score: 72 },
      ]),
    ).toEqual([72]);
  });

  it('dedupes by student and resolved course identity', () => {
    expect(progressReportDedupeKey({ student_id: 's1', course_id: 'c1' })).toBe('s1::c1');
    expect(progressReportDedupeKey({
      student_id: 's1',
      course_id: 'scratch-id',
      course_name: 'Creative Coding with Scratch',
      resolvedCourse: 'Python for Beginners',
      resolvedCourseId: 'python-id',
    })).toBe('s1::python-id');
  });

  it('prefers roll marks when enough records exist, otherwise published participation_score', () => {
    expect(resolveReportAttendance([82, 88], ['present', 'late', 'absent', 'absent'])).toEqual({
      rate: 50,
      source: 'manual_roll',
      recordCount: 4,
    });
    expect(resolveReportAttendance([82, 88], ['absent'])).toEqual({
      rate: 85,
      source: 'result_entry',
      recordCount: 2,
    });
    expect(resolveReportAttendance([], ['present', 'late', 'absent'])).toEqual({
      rate: 66.7,
      source: 'manual_roll',
      recordCount: 3,
    });
  });

  it('maps compulsory host-school 3-paper reports cleanly without losing First Test, Second Test and Examination', () => {
    const hostRow = {
      overall_score: 80,
      participation_score: 92,
      attendance_score: 85,
      theory_score: null,
      practical_score: 78,
      engagement_metrics: {
        score_authority: 'host_school',
        programme_standing: 'compulsory',
        classwork_score: 82,
        assessment_score: null,
        first_test_earned: 14,
        first_test_max: 20,
        second_test_earned: 16,
        second_test_max: 20,
        examination_earned: 50,
        examination_max: 60,
        host_total_earned: 80,
        host_total_max: 100,
        host_total_percent: 80,
      },
    };
    const mapped = mapProgressReportScores(hostRow);
    expect(mapped.exam).toBe(80);
    expect(mapped.theory).toBe(83); // 50/60 = 83%
    expect(mapped.assessment).toBe(75); // (14+16)/(20+20) = 30/40 = 75%
    expect(mapped.classwork).toBe(82);

    const summary = extractHostPaperSummary([hostRow]);
    expect(summary.usesHostPapers).toBe(true);
    expect(summary.firstTestLabel).toBe('14/20');
    expect(summary.secondTestLabel).toBe('16/20');
    expect(summary.examinationLabel).toBe('50/60');
    expect(summary.totalLabel).toBe('80/100');
  });
});
