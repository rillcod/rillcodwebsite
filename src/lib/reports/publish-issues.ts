import { courseConflictsWithClassSection } from '@/lib/reports/class-course';
import { hostSchoolScoreboard } from '@/lib/academic/host-marks';
import { parseScoreAuthority } from '@/lib/reports/complement';

type ReportLike = Record<string, unknown>;

/**
 * What is still missing before a family may see this report, in plain words.
 * The server decides with this list, and Publish & Share shows the same list,
 * so a teacher never has to press Publish to find out what is wrong.
 */
export function progressReportPublishIssues(report: ReportLike): string[] {
  const issues: string[] = [];
  const text = (value: unknown) => String(value ?? '').trim();
  const isUnset = (value: unknown) => value === null || value === undefined || value === '';
  const score = (value: unknown) => typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  const scoreReady = (value: unknown) => !isUnset(value) && Number.isFinite(score(value)) && score(value) >= 0 && score(value) <= 100;
  const optionalScoreInvalid = (value: unknown) => !isUnset(value) && !scoreReady(value);
  const metrics = report.engagement_metrics && typeof report.engagement_metrics === 'object' && !Array.isArray(report.engagement_metrics)
    ? report.engagement_metrics as Record<string, unknown>
    : {};
  const isSchoolReport = ['basic', 'secondary', 'unified', 'school'].includes(text(report.school_section));

  if (metrics.host_review_required === true) {
    issues.push("Open Write and check the First Test, Second Test and Examination marks.");
  }
  const hostSchool = parseScoreAuthority(metrics) === 'host_school';
  const hostBoard = hostSchoolScoreboard(metrics);
  if (hostSchool && !hostBoard?.complete) {
    const customScope = Array.isArray(metrics.active_papers) && hostBoard && hostBoard.activeKinds.length < 3;
    issues.push(
      customScope
        ? `Enter the ${hostBoard.papers.map((p) => p.label).join(' and ')} mark${hostBoard.papers.length === 1 ? '' : 's'}.`
        : "Enter the First Test, Second Test and Examination marks. This school needs all three.",
    );
  }

  if (!text(report.student_id)) issues.push("This report is not linked to a student.");
  if (!text(report.student_name)) issues.push("Add the student's name.");
  if (!text(report.section_class)) issues.push("Choose the class.");
  if (!text(report.course_name)) issues.push("Choose the course.");
  if (
    text(report.section_class)
    && text(report.course_name)
    && courseConflictsWithClassSection({
      sectionClass: text(report.section_class),
      courseName: text(report.course_name),
    })
  ) {
    issues.push("The course does not match the student's class. Choose the right course.");
  }
  if (!text(report.report_term)) issues.push("Choose the term.");
  if (isSchoolReport && !text(report.report_period)) issues.push("Choose the school year.");
  if (!isSchoolReport && text(report.school_section) && !text(report.course_duration)) issues.push("Add how long the course runs.");
  if (!text(report.report_date)) issues.push("Add the report date.");
  if (!text(report.instructor_name)) issues.push("Add the teacher's name.");
  if (!hostSchool) {
    if (optionalScoreInvalid(report.theory_score)) issues.push("The examination score must be from 0 to 100.");
    if (optionalScoreInvalid(metrics.assessment_score)) issues.push("The test score must be from 0 to 100.");
  }
  if (optionalScoreInvalid(metrics.classwork_score)) issues.push("The class exercises score must be from 0 to 100.");
  if (optionalScoreInvalid(report.practical_score)) issues.push("The practical score must be from 0 to 100.");
  if (optionalScoreInvalid(report.attendance_score)) issues.push("The homework score must be from 0 to 100.");
  if (!hostSchool && metrics.assignment_evidence_missing === true) issues.push("No homework record was found. Enter the real homework score.");
  if (!hostSchool && metrics.attendance_evidence_missing === true) issues.push("No attendance record was found. Enter the real attendance.");
  if (optionalScoreInvalid(report.participation_score)) issues.push("Attendance must be from 0 to 100.");
  if (!hostSchool) {
    const hasAtLeastOneComponent = [
      report.theory_score,
      metrics.assessment_score,
      metrics.classwork_score,
      report.practical_score,
      report.attendance_score,
      report.participation_score,
    ].some((val) => scoreReady(val));
    if (!hasAtLeastOneComponent) {
      issues.push("Enter at least one test, exam or class work score.");
    }
  }
  if (!scoreReady(report.overall_score)) issues.push("The total score is missing.");
  if (!text(report.overall_grade)) issues.push("The grade is missing.");
  if (!text(report.key_strengths)) issues.push("Write the Key Strengths comment.");
  if (!text(report.areas_for_growth)) issues.push("Write the Areas for Growth comment.");
  return issues;
}
