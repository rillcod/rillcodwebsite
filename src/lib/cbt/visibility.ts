import type { SupabaseClient } from '@supabase/supabase-js';
import { learnerViews } from '@/lib/programmes/places';
import { resolveStudentProgramScope } from '@/lib/assignments/visibility';
import {
  assessmentVisibleToStudent,
  loadAssessmentStudentProfile,
  type AssessmentStudentScope,
} from '@/lib/academic/assessment-visibility';

export type CbtStudentScope = AssessmentStudentScope;

export interface StudentCbtProgramScope {
  programIds: Set<string>;
  courseIds: Set<string>;
}

/**
 * Programmes a student may access CBT for — formal enrollments plus the
 * programme tied to their class (many school students only have class placement).
 */
export async function resolveStudentCbtScope(
  admin: SupabaseClient,
  studentId: string,
  classId: string | null,
): Promise<StudentCbtProgramScope> {
  return resolveStudentProgramScope(admin, studentId, classId);
}

/** Whether an active CBT exam should appear for this student. */
export function cbtExamVisibleToStudent(
  exam: any,
  student: CbtStudentScope,
  scope: StudentCbtProgramScope,
): boolean {
  return assessmentVisibleToStudent(exam, student, scope);
}

/** One view for each class the learner is in, with what that class may sit. */
export async function cbtViews(admin: SupabaseClient, student: CbtStudentScope) {
  return Promise.all((await learnerViews(admin, student)).map(async (view) => ({
    student: view,
    scope: await resolveStudentCbtScope(admin, view.id, view.class_id),
  })));
}

/** May this learner sit this exam in any of their classes? */
export const cbtExamOpenTo = (exam: any, views: Awaited<ReturnType<typeof cbtViews>>) =>
  views.some((view) => cbtExamVisibleToStudent(exam, view.student, view.scope));

/** Load a student's portal profile fields needed for CBT visibility checks. */
export async function loadCbtStudentProfile(
  admin: SupabaseClient,
  userId: string,
): Promise<CbtStudentScope | null> {
  return loadAssessmentStudentProfile(admin, userId);
}
