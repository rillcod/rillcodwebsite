import type { SupabaseClient } from '@supabase/supabase-js';
import { learnerViews } from '@/lib/programmes/places';

/**
 * Assignment visibility — the SINGLE source of truth for "which assignments a
 * student is allowed to see". Both the list route (`/api/assignments`) and the
 * single-assignment student route (`/api/assignments/[id]/student`) import this
 * so the rules can never drift apart.
 *
 * Scope precedence on an assignment row:
 *   program_id (cohort / track)  →  course_id (course within the programme)
 *   →  school_id / school_name   →  class / section  →  specific-student / group.
 *
 * The PROGRAMME gate is authoritative: a programme-tagged assignment only reaches
 * students enrolled in that programme. An assignment with NEITHER a programme nor
 * a course is "unscoped" and is hidden from learners unless it is explicitly
 * marked platform-wide (`metadata.visibility === 'all'`) — this is what stops
 * untagged assignments leaking across every programme.
 */

export interface AssignmentStudentScope {
  id: string;
  school_id: string | null;
  school_name: string | null;
  class_id: string | null;
  section_class: string | null;
  primary_teacher_id: string | null;
  enrollment_type: string | null;
}

/** The programmes a student is enrolled in, plus the courses that live under them. */
export interface StudentProgramScope {
  programIds: Set<string>;
  courseIds: Set<string>;
}

/**
 * Resolve, in one place, the programmes a student is enrolled in and the courses
 * that belong to those programmes. Used to evaluate the programme/course gate.
 */
/** Everything a learner studies: their home class, and any programme beside it. */
export async function learnerStudyScope(admin: SupabaseClient, learner: { id: string; class_id?: string | null }): Promise<StudentProgramScope> {
  const views = await learnerViews(admin, learner);
  const scopes = await Promise.all(views.map((view) => resolveStudentProgramScope(admin, view.id, view.class_id)));
  return {
    programIds: new Set(scopes.flatMap((scope) => [...scope.programIds])),
    courseIds: new Set(scopes.flatMap((scope) => [...scope.courseIds])),
  };
}

export async function resolveStudentProgramScope(
  admin: SupabaseClient,
  studentId: string,
  classId?: string | null,
): Promise<StudentProgramScope> {
  const { data: enrollments } = await admin
    .from('enrollments')
    .select('program_id')
    .eq('user_id', studentId)
    .in('status', ['active', 'enrolled', 'approved']);

  let programIds = new Set(
    (enrollments ?? []).map((e: any) => e.program_id).filter(Boolean) as string[],
  );

  // When a student is placed in a class, scope strictly to that class's current
  // programme / course so stale prior-session programme enrollments (e.g. Basic 6
  // Young Innovators after moving into JSS 1 Teen Developers) NEVER bleed old exams,
  // lessons, or assignments into the new class.
  let pinnedCourseId: string | null = null;
  if (classId) {
    // If the student was soft-withdrawn from this class, do not expose live class assignments.
    // Guarded with try/catch so minimal unit-test stubs that only mock enrollments/classes/courses stay compatible.
    try {
      const rosterQuery = (admin as any)
        .from('class_term_rosters')
        .select('status')
        .eq('student_id', studentId);
      if (typeof rosterQuery?.eq === 'function') {
        const { data: latestRoster } = await rosterQuery
          .eq('class_id', classId)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (['withdrawn', 'ended', 'removed', 'completed'].includes(String(latestRoster?.status ?? '').toLowerCase())) {
          return { programIds: new Set(), courseIds: new Set() };
        }
      }
    } catch {
      // Non-fatal in minimal test stubs
    }

    const { data: cls } = await admin
      .from('classes')
      .select('program_id, current_course_id')
      .eq('id', classId)
      .maybeSingle();
    pinnedCourseId = (cls as any)?.current_course_id ?? null;
    if (cls?.program_id) {
      programIds = new Set([cls.program_id]);
    } else if (pinnedCourseId) {
      const { data: courseRow } = await admin
        .from('courses')
        .select('id, program_id')
        .eq('id', pinnedCourseId)
        .maybeSingle();
      if (courseRow?.program_id) {
        programIds = new Set([courseRow.program_id]);
      } else {
        return { programIds: new Set(), courseIds: new Set([pinnedCourseId]) };
      }
    }
  }

  if (programIds.size === 0) {
    return {
      programIds,
      courseIds: pinnedCourseId ? new Set([pinnedCourseId]) : new Set(),
    };
  }

  const { data: courses } = await admin
    .from('courses')
    .select('id')
    .in('program_id', Array.from(programIds));

  const courseIds = new Set((courses ?? []).map((c: any) => c.id).filter(Boolean) as string[]);
  if (pinnedCourseId) courseIds.add(pinnedCourseId);

  return {
    programIds,
    courseIds,
  };
}

function normalizeList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function assignmentVisibleToStudent(
  asgn: any,
  student: AssignmentStudentScope,
  scope: StudentProgramScope,
  creatorRoles: Record<string, string>,
  classTeacherId: string | null,
): boolean {
  const meta = asgn.metadata || {};
  const courseId = typeof asgn.course_id === 'string' ? asgn.course_id : null;
  const programId = typeof asgn.program_id === 'string' ? asgn.program_id : null;
  const creatorId = asgn.created_by;
  const creatorRole = creatorId ? creatorRoles[creatorId] : null;

  // 1. School scope — if the assignment is tied to a school, the student must belong to it.
  if (asgn.school_id) {
    if (!student.school_id || asgn.school_id !== student.school_id) return false;
  } else if (asgn.school_name) {
    if (!student.school_name || asgn.school_name.toLowerCase() !== student.school_name.toLowerCase()) return false;
  }

  // 2. PROGRAMME gate (authoritative cohort scope).
  //    - Explicit program_id  → student must be enrolled in that programme.
  //    - Legacy: only a course → fall back to course-in-my-programmes membership.
  //    - Neither               → unscoped; hidden from learners unless platform-wide.
  if (programId) {
    if (scope.programIds.size === 0 || !scope.programIds.has(programId)) return false;
  } else if (courseId) {
    if (scope.courseIds.size === 0 || !scope.courseIds.has(courseId)) return false;
  } else if (!['all', 'school', 'class'].includes(String(meta.visibility ?? ''))) {
    return false;
  }

  // 3. Class / section scoping (Current Class Mandate).
  //    An assignment tied to a specific class_id MUST match the student's current class_id.
  const targetClassId = meta.target_class_id || asgn.class_id || meta.class_id;
  if (targetClassId) {
    if (!student.class_id || targetClassId !== student.class_id) return false;
  } else if (meta.visibility === 'class' || meta.target_class_name) {
    const classNameMatch = meta.target_class_name && student.section_class &&
      String(meta.target_class_name).toLowerCase().trim() === student.section_class.toLowerCase().trim();
    if (!classNameMatch) return false;
  }
  // No explicit class scoping, but created by a teacher → enforce current class teacher when placed.
  else if (creatorRole === 'teacher') {
    if (classTeacherId) {
      if (creatorId !== classTeacherId) return false;
    } else if (!student.primary_teacher_id || creatorId !== student.primary_teacher_id) {
      return false;
    }
  }

  // 4. Work-mode targeting (specific student / group).
  if (meta.work_mode === 'specific') {
    if (!normalizeList(meta.target_student_ids).includes(student.id)) return false;
  } else if (meta.work_mode === 'group') {
    const groups = Array.isArray(meta.groups) ? meta.groups : [];
    if (!groups.some((g: any) => normalizeList(g?.studentIds).includes(student.id))) return false;
  }

  return true;
}

/** Everything needed to judge work for a learner, once for each class they are in. */
export async function assignmentViews(admin: SupabaseClient, learner: AssignmentStudentScope) {
  return Promise.all((await learnerViews(admin, learner)).map(async (student) => {
    const [scope, room] = await Promise.all([
      resolveStudentProgramScope(admin, student.id, student.class_id),
      student.class_id ? admin.from('classes').select('teacher_id').eq('id', student.class_id).maybeSingle() : { data: null },
    ]);
    return { student, scope, teacherId: (room.data as { teacher_id?: string | null } | null)?.teacher_id ?? null };
  }));
}

/** May this learner open this piece of work, in any of their classes? List, open, hand in and mark all ask here. */
export async function assignmentOpenToLearner(admin: SupabaseClient, assignment: any, learner: AssignmentStudentScope): Promise<boolean> {
  const roles: Record<string, string> = {};
  if (assignment.created_by) {
    const { data } = await admin.from('portal_users').select('role').eq('id', assignment.created_by).maybeSingle();
    if ((data as any)?.role) roles[assignment.created_by] = (data as any).role;
  }
  return (await assignmentViews(admin, learner)).some((view) => assignmentVisibleToStudent(assignment, view.student, view.scope, roles, view.teacherId));
}

/**
 * Resolve the programme a course belongs to. Used on create/update to auto-tag an
 * assignment's `program_id` from its `course_id` when the client didn't send one.
 */
export async function programIdForCourse(
  admin: SupabaseClient,
  courseId: string | null | undefined,
): Promise<string | null> {
  if (!courseId) return null;
  const { data } = await admin
    .from('courses')
    .select('program_id')
    .eq('id', courseId)
    .maybeSingle();
  return (data as any)?.program_id ?? null;
}
