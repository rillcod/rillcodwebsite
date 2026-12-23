/**
 * Pure session & class-section isolation rules for Standing Classrooms + Frozen Term Snapshots.
 *
 * Guarantees:
 * 1. Viewing a PAST term always displays & filters by the frozen `section_class`, `student_grade`,
 *    and `school_name` recorded on that term's report card — never the student's promoted class today.
 * 2. Viewing the LIVE term prevents last year's promoted students (now in another teacher's class)
 *    from bleeding into their former teacher's live "No Report Yet" list.
 * 3. Viewing a PAST term hides brand-new current-session intakes who had no report in that past term
 *    (unless the staff user explicitly enables `showAllSessionsRoster`).
 */

export function resolveEffectiveReportClassName(
  student: any,
  report: { section_class?: string | null } | null | undefined,
  isLiveSession: boolean,
): string {
  if (!isLiveSession && report?.section_class) {
    return String(report.section_class);
  }
  return student?.classes?.name ?? student?.section_class ?? report?.section_class ?? '';
}

export function resolveEffectiveReportGrade(
  student: any,
  report: { student_grade?: string | null } | null | undefined,
  isLiveSession: boolean,
): string {
  if (!isLiveSession && report?.student_grade) {
    return String(report.student_grade);
  }
  return String(student?.grade ?? student?.grade_level ?? report?.student_grade ?? '');
}

export function resolveEffectiveReportSchoolName(
  student: any,
  report: { school_name?: string | null } | null | undefined,
  isLiveSession: boolean,
): string {
  if (!isLiveSession && report?.school_name) {
    return String(report.school_name);
  }
  return student?.schools?.name ?? student?.school_name ?? report?.school_name ?? '';
}

export function shouldIncludeStudentInSessionResultsView(params: {
  student: any;
  report: unknown;
  isLiveSession: boolean;
  showAllSessionsRoster: boolean;
  viewerRole?: string | null;
  viewerId?: string | null;
  isConfirmedInCurrentSession: boolean;
  /** On the class register of the past term being viewed. */
  onTermRegister?: boolean;
}): boolean {
  const {
    student,
    report,
    isLiveSession,
    showAllSessionsRoster,
    viewerRole,
    viewerId,
    isConfirmedInCurrentSession,
  } = params;

  // Never hide an actual saved report card for the selected term!
  if (report) return true;

  // Staff explicitly requested the full cross-session directory
  if (showAllSessionsRoster) return true;

  // Past session: do not clutter historical terms with brand-new intakes who had no report then
  // Those who were in class that term stay, so a missing report can be seen and written.
  if (!isLiveSession) return params.onTermRegister === true;

  // Live session: must be confirmed for the current session
  if (!isConfirmedInCurrentSession) return false;

  // Live session teacher isolation: if this student was promoted into ANOTHER teacher's class,
  // do not show them as "No report yet" on their former teacher's live roster.
  if (viewerRole === 'teacher' && viewerId) {
    const currentClassTeacherId = student?.classes?.teacher_id ?? null;
    if (currentClassTeacherId && currentClassTeacherId !== viewerId) {
      return false;
    }
  }

  return true;
}
