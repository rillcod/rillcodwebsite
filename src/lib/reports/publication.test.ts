import { describe, expect, it } from 'vitest';
import { progressReportPublishIssues, publishedProgressReportEditIssue } from './publication';

const validReport = {
  student_id: 'student-1', student_name: 'Ada Student', section_class: 'JSS1A', course_name: 'Coding',
  report_term: 'First Term', report_period: '2026/2027', school_section: 'school', report_date: '2026-07-10',
  instructor_name: 'Teacher', theory_score: 70, practical_score: 70, attendance_score: 70,
  participation_score: 70, overall_score: 70, overall_grade: 'B2', key_strengths: 'Strong effort',
  areas_for_growth: 'More practice', engagement_metrics: { classwork_score: 70, assessment_score: 70 },
};

describe('progressReportPublishIssues', () => {
  it('accepts a complete school report', () => expect(progressReportPublishIssues(validReport)).toEqual([]));
  it('requires the academic period for school reports', () => expect(progressReportPublishIssues({ ...validReport, report_period: '' })).toContain("Choose the school year."));
  it('rejects invalid component scores', () => expect(progressReportPublishIssues({ ...validReport, theory_score: 101 })).toContain("The examination score must be from 0 to 100."));
  it('requires qualitative comments', () => expect(progressReportPublishIssues({ ...validReport, key_strengths: '' })).toContain("Write the Key Strengths comment."));
  it('blocks publishing when automated assignment evidence is missing', () => expect(progressReportPublishIssues({ ...validReport, engagement_metrics: { classwork_score: 70, assessment_score: 70, assignment_evidence_missing: true } })).toContain("No homework record was found. Enter the real homework score."));
  it('requires Write review for compulsory school papers prepared through Auto-fill', () => expect(progressReportPublishIssues({
    ...validReport,
    engagement_metrics: { classwork_score: 70, assessment_score: 70, score_authority: 'host_school', host_review_required: true },
  })).toContain("Open Write and check the First Test, Second Test and Examination marks."));
  it('requires all three official papers for a compulsory school report', () => expect(progressReportPublishIssues({
    ...validReport,
    engagement_metrics: {
      classwork_score: 70,
      assessment_score: 70,
      score_authority: 'host_school',
      programme_standing: 'compulsory',
      first_test_earned: 14,
      first_test_max: 20,
    },
  })).toContain("Enter the First Test, Second Test and Examination marks. This school needs all three."));
  it('does not demand theory or assessment 6-box columns when the three papers are on the record', () => expect(progressReportPublishIssues({
    ...validReport,
    theory_score: null,
    engagement_metrics: {
      classwork_score: 70,
      score_authority: 'host_school',
      programme_standing: 'compulsory',
      first_test_earned: 14,
      first_test_max: 20,
      second_test_earned: 16,
      second_test_max: 20,
      examination_earned: 50,
      examination_max: 60,
    },
  })).toEqual([]));
  it('blocks publishing when course_name conflicts with section_class programme', () => expect(progressReportPublishIssues({
    ...validReport,
    section_class: 'Abundant Grace · Teen Dev · JSS 1 - SS 3',
    course_name: 'Creative Coding with Scratch',
  })).toContain("The course does not match the student's class. Choose the right course."));

  it('allows publishing an exam-only or single-test report in Standard Format', () => {
    expect(progressReportPublishIssues({
      ...validReport,
      theory_score: 80,
      practical_score: null,
      attendance_score: null,
      participation_score: null,
      overall_score: 80,
      overall_grade: 'A1',
      engagement_metrics: { classwork_score: null, assessment_score: null },
    })).toEqual([]);
  });

  it('allows publishing a scoped Exam-only or 1-Test+Exam compulsory school report', () => {
    expect(progressReportPublishIssues({
      ...validReport,
      theory_score: null,
      practical_score: null,
      attendance_score: null,
      participation_score: null,
      overall_score: 80,
      overall_grade: 'A1',
      engagement_metrics: {
        score_authority: 'host_school',
        programme_standing: 'compulsory',
        active_papers: ['examination'],
        examination_earned: 48,
        examination_max: 60,
      },
    })).toEqual([]);
  });

  it('rejects a Standard Format report with no recorded scores at all', () => {
    expect(progressReportPublishIssues({
      ...validReport,
      theory_score: null,
      practical_score: null,
      attendance_score: null,
      participation_score: null,
      engagement_metrics: { classwork_score: null, assessment_score: null },
    })).toContain("Enter at least one test, exam or class work score.");
  });
});

describe('publishedProgressReportEditIssue', () => {
  it('allows normal draft editing', () => {
    expect(publishedProgressReportEditIssue({ is_published: false }, { theory_score: 80 })).toBeNull();
  });

  it('requires an explicit unpublish before academic changes', () => {
    expect(publishedProgressReportEditIssue(
      { is_published: true },
      { theory_score: 80 },
    )).toContain('Unpublish');
  });

  it('allows a clean unpublish transition but not unpublish-and-edit in one request', () => {
    expect(publishedProgressReportEditIssue({ is_published: true }, { is_published: false })).toBeNull();
    expect(publishedProgressReportEditIssue(
      { is_published: true },
      { is_published: false, theory_score: 80 },
    )).toContain('Unpublish');
  });

  it('allows finance notice maintenance without changing the academic record', () => {
    expect(publishedProgressReportEditIssue(
      { is_published: true },
      { show_payment_notice: true },
    )).toBeNull();
  });
});
