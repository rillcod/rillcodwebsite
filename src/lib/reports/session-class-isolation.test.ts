import { describe, expect, it } from 'vitest';
import {
  resolveEffectiveReportClassName,
  resolveEffectiveReportGrade,
  resolveEffectiveReportSchoolName,
  shouldIncludeStudentInSessionResultsView,
} from './session-class-isolation';

describe('session-class-isolation (Standing Classrooms + Frozen Term Snapshots)', () => {
  const promotedStudent = {
    id: 'stu-1',
    full_name: 'Chinedu Okafor',
    grade: 'JSS 2',
    section_class: 'JSS 2A',
    school_name: 'New Horizon College',
    classes: { id: 'cls-jss2a', name: 'JSS 2A', teacher_id: 'teacher-b' },
    schools: { id: 'sch-2', name: 'New Horizon College' },
  };

  const pastTermReport = {
    id: 'rep-2025-t3',
    section_class: 'JSS 1A',
    student_grade: 'JSS 1',
    school_name: 'Alpha Academy',
  };

  it('uses frozen report section_class, grade, and school when viewing a past session', () => {
    expect(resolveEffectiveReportClassName(promotedStudent, pastTermReport, false)).toBe('JSS 1A');
    expect(resolveEffectiveReportGrade(promotedStudent, pastTermReport, false)).toBe('JSS 1');
    expect(resolveEffectiveReportSchoolName(promotedStudent, pastTermReport, false)).toBe('Alpha Academy');
  });

  it('uses live student class, grade, and school when viewing the current live session', () => {
    expect(resolveEffectiveReportClassName(promotedStudent, pastTermReport, true)).toBe('JSS 2A');
    expect(resolveEffectiveReportGrade(promotedStudent, pastTermReport, true)).toBe('JSS 2');
    expect(resolveEffectiveReportSchoolName(promotedStudent, pastTermReport, true)).toBe('New Horizon College');
  });

  it('blocks promoted students now in Teacher B class from bleeding into Teacher A live No-Report list', () => {
    // Teacher A viewing LIVE session (no report yet for Chinedu in JSS 1A) -> excluded!
    expect(
      shouldIncludeStudentInSessionResultsView({
        student: promotedStudent,
        report: null,
        isLiveSession: true,
        showAllSessionsRoster: false,
        viewerRole: 'teacher',
        viewerId: 'teacher-a',
        isConfirmedInCurrentSession: true,
      }),
    ).toBe(false);

    // Teacher B (current class teacher) viewing LIVE session -> included!
    expect(
      shouldIncludeStudentInSessionResultsView({
        student: promotedStudent,
        report: null,
        isLiveSession: true,
        showAllSessionsRoster: false,
        viewerRole: 'teacher',
        viewerId: 'teacher-b',
        isConfirmedInCurrentSession: true,
      }),
    ).toBe(true);

    // Teacher A viewing PAST session where Chinedu HAS a saved JSS 1A report -> included!
    expect(
      shouldIncludeStudentInSessionResultsView({
        student: promotedStudent,
        report: pastTermReport,
        isLiveSession: false,
        showAllSessionsRoster: false,
        viewerRole: 'teacher',
        viewerId: 'teacher-a',
        isConfirmedInCurrentSession: true,
      }),
    ).toBe(true);

    // Brand-new intake with NO report in a PAST session -> hidden unless showAllSessionsRoster is true
    expect(
      shouldIncludeStudentInSessionResultsView({
        student: promotedStudent,
        report: null,
        isLiveSession: false,
        showAllSessionsRoster: false,
        viewerRole: 'admin',
        viewerId: 'admin-1',
        isConfirmedInCurrentSession: true,
      }),
    ).toBe(false);
  });

  it('keeps a learner on a past term register even without a report', () => {
    const view = { student: promotedStudent, report: null, isLiveSession: false, showAllSessionsRoster: false, viewerRole: 'teacher', viewerId: 'teacher-a', isConfirmedInCurrentSession: true };
    expect(shouldIncludeStudentInSessionResultsView({ ...view, onTermRegister: true })).toBe(true);
    expect(shouldIncludeStudentInSessionResultsView(view)).toBe(false);
  });
});
