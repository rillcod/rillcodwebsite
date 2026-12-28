import { requireSupabaseWrite } from '@/lib/supabase/require-result';

export interface TeacherHandoverOptions {
  outgoingTeacherId: string;
  replacementTeacherId: string;
  classIds: string[];
  schoolIds: string[];
  /** When set, only hand over reports/lessons/batches for the whole teacher if unscoped. */
  scopedSchoolId?: string | null;
  /** Only these classes and their learners change hands. Results already written stay with whoever wrote them. */
  justClasses?: boolean;
  nowIso?: string;
}

/**
 * Single shared engine for handing over a teacher's schools, classes, learners,
 * reports, lesson plans, exams, assignments, and registration batches to a
 * replacement teacher — used by both `POST /api/admin/teachers/swap` and
 * `DELETE /api/portal-users/[id]` so handover behavior never diverges.
 */
export async function handoverTeacherWork(
  admin: any,
  opts: TeacherHandoverOptions,
): Promise<{ classesMoved: number; schoolsSynced: number }> {
  const {
    outgoingTeacherId,
    replacementTeacherId,
    classIds,
    schoolIds,
    scopedSchoolId = null,
    nowIso = new Date().toISOString(),
  } = opts;

  const uniqueSchoolIds = Array.from(new Set(schoolIds.filter(Boolean)));
  const primarySchoolId = uniqueSchoolIds[0] ?? null;

  // 1. Auto-deploy replacement teacher to every covered school so nothing breaks
  if (uniqueSchoolIds.length > 0) {
    const { data: existingTargetSchools } = await admin
      .from('teacher_schools')
      .select('school_id')
      .eq('teacher_id', replacementTeacherId);
    const existingSet = new Set(
      (existingTargetSchools ?? []).map((r: any) => r.school_id),
    );
    const toInsert = uniqueSchoolIds
      .filter((sid) => !existingSet.has(sid))
      .map((school_id) => ({ teacher_id: replacementTeacherId, school_id }));
    if (toInsert.length > 0) {
      await requireSupabaseWrite(
        admin.from('teacher_schools').insert(toInsert),
        'Deploy replacement teacher to partner schools',
      );
    }

    const { data: repRow } = await admin
      .from('portal_users')
      .select('school_id')
      .eq('id', replacementTeacherId)
      .maybeSingle();
    if (!repRow?.school_id && primarySchoolId) {
      await admin
        .from('portal_users')
        .update({ school_id: primarySchoolId, updated_at: nowIso })
        .eq('id', replacementTeacherId);
    }
  }

  // 2. Move owned classes, learners, exams, and assignments
  if (classIds.length > 0) {
    await requireSupabaseWrite(
      admin
        .from('classes')
        .update({ teacher_id: replacementTeacherId, updated_at: nowIso })
        .in('id', classIds),
      'Reassign classes to replacement teacher',
    );
    await requireSupabaseWrite(
      admin
        .from('portal_users')
        .update({ primary_teacher_id: replacementTeacherId, updated_at: nowIso })
        .in('class_id', classIds)
        .eq('role', 'student'),
      'Reassign class learners to replacement teacher',
    );
    // Best-effort transfer of class-bound exams & assignments so the replacement can grade them
    await admin
      .from('cbt_exams')
      .update({ created_by: replacementTeacherId })
      .eq('created_by', outgoingTeacherId)
      .in('class_id', classIds);
    await admin
      .from('assignments')
      .update({ created_by: replacementTeacherId })
      .eq('created_by', outgoingTeacherId)
      .in('class_id', classIds);
  }

  // 3. Transfer authored teaching artifacts (reports, lesson plans, registration history)
  if (opts.justClasses) {
    // Nothing more to move.
  } else if (scopedSchoolId) {
    // School-scoped swap: only move reports belonging to that school
    await requireSupabaseWrite(
      admin
        .from('student_progress_reports')
        .update({ teacher_id: replacementTeacherId })
        .eq('teacher_id', outgoingTeacherId)
        .eq('school_id', scopedSchoolId),
      'Reassign school progress reports to replacement teacher',
    );
  } else {
    await requireSupabaseWrite(
      admin
        .from('student_progress_reports')
        .update({ teacher_id: replacementTeacherId })
        .eq('teacher_id', outgoingTeacherId),
      'Reassign progress reports to replacement teacher',
    );
    await requireSupabaseWrite(
      admin
        .from('lesson_plans')
        .update({ created_by: replacementTeacherId })
        .eq('created_by', outgoingTeacherId),
      'Reassign lesson plans to replacement teacher',
    );
    await requireSupabaseWrite(
      admin
        .from('registration_batches')
        .update({ created_by: replacementTeacherId })
        .eq('created_by', outgoingTeacherId),
      'Reassign registration history to replacement teacher',
    );
  }

  return {
    classesMoved: classIds.length,
    schoolsSynced: uniqueSchoolIds.length,
  };
}

/**
 * Cleanly detaches classes and learners from an outgoing teacher without deleting
 * any students, grades, reports, exams, or lessons.
 */
export async function unassignTeacherClasses(
  admin: any,
  classIds: string[],
  nowIso = new Date().toISOString(),
): Promise<{ classesDetached: number }> {
  if (classIds.length === 0) return { classesDetached: 0 };

  await requireSupabaseWrite(
    admin
      .from('classes')
      .update({ teacher_id: null, updated_at: nowIso })
      .in('id', classIds),
    'Detach classes from outgoing teacher',
  );
  await requireSupabaseWrite(
    admin
      .from('portal_users')
      .update({ primary_teacher_id: null, updated_at: nowIso })
      .in('class_id', classIds)
      .eq('role', 'student'),
    'Detach class learners from outgoing teacher',
  );

  return { classesDetached: classIds.length };
}
