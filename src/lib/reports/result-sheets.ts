import type { BroadsheetStudentRow, ClassBroadsheet } from './office-printables';

export type SheetLearner = { id: string; name: string; grade: string | null; className: string; schoolName: string; reports: any[] };

const key = (text: string | null | undefined) => (text ?? '').trim().toLowerCase();

/**
 * One broadsheet for each class and course, so a position is always a place in one class and never
 * among children of another school. Everyone in the class counts; only the chosen are listed.
 */
export function classSheets(everyone: readonly SheetLearner[], chosen: ReadonlySet<string>): ClassBroadsheet[] {
  const rooms = new Map<string, SheetLearner[]>();
  for (const one of everyone) {
    const room = `${key(one.schoolName)}|${key(one.className)}`;
    rooms.set(room, [...(rooms.get(room) ?? []), one]);
  }
  const sheets: ClassBroadsheet[] = [];
  for (const learners of rooms.values()) {
    if (!learners.some((one) => chosen.has(one.id))) continue;
    const courses = new Map<string, any[]>();
    for (const report of learners.flatMap((one) => one.reports)) courses.set(key(report.course_name), [...(courses.get(key(report.course_name)) ?? []), report]);
    // A learner with no result yet belongs on the sheet of the course most of the class is doing.
    const names = [...courses].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([name]) => name);
    for (const course of names.length ? names : ['']) {
      const students: BroadsheetStudentRow[] = learners.flatMap((one) => {
        const report = one.reports.find((r) => key(r.course_name) === course) ?? null;
        if (!report && (one.reports.length > 0 || course !== (names[0] ?? ''))) return [];
        return [{ id: one.id, full_name: one.name, student_grade: one.grade, class_label: one.className, school_name: one.schoolName, report }];
      }).sort((a, b) => a.full_name.localeCompare(b.full_name));
      if (!students.some((row) => chosen.has(row.id))) continue;
      const reports = courses.get(course) ?? [];
      const teachers = new Set(reports.map((r) => String(r.instructor_name ?? '').trim()).filter(Boolean));
      sheets.push({
        students, only: chosen, className: learners[0].className, schoolName: learners[0].schoolName,
        courseName: reports[0]?.course_name ?? null, instructorName: teachers.size === 1 ? [...teachers][0] : null,
      });
    }
  }
  return sheets.sort((a, b) => (a.schoolName ?? '').localeCompare(b.schoolName ?? '') || (a.className ?? '').localeCompare(b.className ?? '', undefined, { numeric: true }) || (a.courseName ?? '').localeCompare(b.courseName ?? ''));
}
