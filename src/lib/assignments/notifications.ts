import { learnerSubmissionState } from '@/lib/assignments/learner-state';
import { matchesAssignmentSession, resolveAssignmentTermId } from '@/lib/assignments/session';
import { watToday } from '@/lib/notifications/term-window';
import { cbtExamOpenTo, cbtViews, loadCbtStudentProfile } from '@/lib/cbt/visibility';
import { clockWords } from '@/config/office';
import { onlyHere } from '@/lib/academic/standing';
import { learnerInClass } from '@/lib/programmes/places';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { createAdminClient } from '@/lib/supabase/admin';
import { sendPushNotification } from '@/lib/push';
import { recordDeadLetter } from '@/lib/operations/dead-letter';
import {
  deliverNotificationsOnce,
  notificationKey,
  type NotificationSource,
} from '@/lib/notifications/deliver-once';

export type AssignmentReleaseNotificationResult = {
  status: 'sent' | 'already_notified' | 'no_recipients' | 'failed';
  recipients: number;
  notificationsCreated: number;
  pushSent: number;
  deadLetterId?: string | null;
  error?: string;
};

/** The source descriptor for one assignment release. */
export function assignmentReleaseSource(input: {
  assignmentId: string;
  releaseVersion: string;
}): NotificationSource {
  return {
    sourceType: 'assignment_release',
    sourceId: input.assignmentId,
    // updated_at, so re-releasing a changed assignment notifies again while a
    // retry of the same release does not.
    version: input.releaseVersion,
  };
}

/**
 * Kept as the named entry point for this event, but the key itself is built by
 * the shared helper.
 *
 * This function used to compose the string here, which meant the platform had
 * two spellings of one idea the moment a second caller needed idempotency. The
 * format below is the shared one; nothing depended on the old ordering, because
 * no row carried a key yet when this changed.
 */
export function assignmentReleaseNotificationKey(input: {
  assignmentId: string;
  releaseVersion: string;
  studentId: string;
}) {
  return notificationKey(assignmentReleaseSource(input), input.studentId);
}

/**
 * Trigger in-app and push notifications for the students targeted by an
 * assignment when it is released (set to active).
 */
export async function triggerAssignmentReleaseNotifications(
  assignmentId: string,
  callerId?: string
): Promise<AssignmentReleaseNotificationResult> {
  const db = createAdminClient();

  const { data: assignment, error: fetchErr } = await db
    .from('assignments')
    .select('id, title, assignment_type, class_id, course_id, program_id, metadata, school_id, school_name, updated_at')
    .eq('id', assignmentId)
    .single();

  if (fetchErr || !assignment) {
    const error = fetchErr?.message || 'Assignment not found';
    const deadLetterId = await recordDeadLetter({
      source: 'assignment_release',
      jobType: 'assignment_release',
      originalJobId: `assignment-release:${assignmentId}:lookup`,
      payload: { assignmentId, callerId: callerId ?? null },
      error,
    });
    return {
      status: 'failed', recipients: 0, notificationsCreated: 0, pushSent: 0,
      deadLetterId, error,
    };
  }

  const metadata = (assignment.metadata as any) || {};
  const isProject = assignment.assignment_type === 'project';
  const href = `/dashboard/${isProject ? 'projects' : 'assignments'}/${assignment.id}`;
  const title = isProject ? 'You have a new project' : 'You have new work to do';
  const message = `"${assignment.title}" is ready. Open it, do it, then send a photo or type your answer.`;
  const now = new Date().toISOString();
  const releaseVersion = assignment.updated_at || now;
  const deadLetterJobId = `assignment-release:${assignment.id}:${releaseVersion}`;

  try {
    const students = await resolveTargetStudents(db, {
      id: assignment.id,
      class_id: assignment.class_id,
      course_id: assignment.course_id,
      program_id: assignment.program_id,
      school_id: assignment.school_id,
      school_name: assignment.school_name,
      metadata,
    });

    if (students.length === 0) {
      return {
        status: 'no_recipients', recipients: 0, notificationsCreated: 0, pushSent: 0,
      };
    }

    const notificationRows = students.map((student) => ({
      user_id: student.id,
      title,
      message,
      type: 'info',
      is_read: false,
      action_url: href,
      notification_channel: 'in_app',
      delivery_status: 'sent',
      sent_at: now,
      created_at: now,
      updated_at: now,
    }));

    // Stamping and batching now live in one place, so every caller that needs
    // idempotency gets the same key format and the same skip-on-retry
    // behaviour rather than its own copy of this loop.
    const delivery = await deliverNotificationsOnce(
      db,
      notificationRows,
      assignmentReleaseSource({ assignmentId: assignment.id, releaseVersion }),
    );
    if (delivery.error) throw new Error(delivery.error);
    const insertedUserIds = delivery.createdUserIds;

    const pushResults = await Promise.allSettled(
      insertedUserIds.map((userId) => sendPushNotification(userId, {
        title,
        body: message,
        url: href,
      }))
    );
    const pushSent = pushResults.reduce((total, result) => (
      result.status === 'fulfilled' ? total + result.value.sent : total
    ), 0);

    return {
      status: insertedUserIds.length > 0 ? 'sent' : 'already_notified',
      recipients: students.length,
      notificationsCreated: insertedUserIds.length,
      pushSent,
    };
  } catch (cause) {
    const error = cause instanceof Error ? cause.message : String(cause);
    const deadLetterId = await recordDeadLetter({
      source: 'assignment_release',
      jobType: 'assignment_release',
      originalJobId: deadLetterJobId,
      payload: { assignmentId, callerId: callerId ?? null },
      error,
    });
    console.error('[assignment notification] Release notification requires recovery:', error);
    return {
      status: 'failed', recipients: 0, notificationsCreated: 0, pushSent: 0,
      deadLetterId, error,
    };
  }
}

/** The whole of tomorrow in Nigeria, which is one hour ahead of UTC. */
export function tomorrowInNigeria(now: Date): { from: string; to: string } {
  const from = new Date(`${watToday(new Date(now.getTime() + 86_400_000))}T00:00:00+01:00`);
  return { from: from.toISOString(), to: new Date(from.getTime() + 86_400_000 - 1).toISOString() };
}

/**
 * "Due tomorrow", in the app and on the phone, to the same learners who were told the work
 * was ready. Whoever has handed in is left alone, and a second run the same day says nothing.
 */
export async function remindAssignmentsDueTomorrow(now = new Date()): Promise<{ assignments: number; reminded: number; failed: number }> {
  const db = createAdminClient();
  const { from, to } = tomorrowInNigeria(now);
  const liveTermId = await resolveAssignmentTermId(db as any, {});
  const { data, error } = await allRows<any>(db
    .from('assignments')
    .select('id, title, assignment_type, due_date, class_id, course_id, program_id, metadata, school_id, school_name, term_id')
    .eq('is_active', true).gte('due_date', from).lte('due_date', to));
  if (error) throw new Error(`The work due tomorrow could not be read: ${error.message}`);
  const due = (data ?? []).filter((row: any) => matchesAssignmentSession(row.term_id, liveTermId, true));

  let reminded = 0;
  let failed = 0;
  for (const row of due) {
    try {
      const learners = await resolveTargetStudents(db, { ...row, metadata: row.metadata || {} });
      const handed = await allRows<any>(db.from('assignment_submissions').select('id, portal_user_id, user_id, status').eq('assignment_id', row.id));
      if (handed.error) throw new Error(handed.error.message);
      const done = new Set((handed.data ?? []).filter((s: any) => learnerSubmissionState(s.status) !== 'action').map((s: any) => s.portal_user_id ?? s.user_id));
      const project = row.assignment_type === 'project';
      const url = `/dashboard/${project ? 'projects' : 'assignments'}/${row.id}`;
      const title = project ? 'Your project is due tomorrow' : 'Your work is due tomorrow';
      const message = `"${row.title}" is due tomorrow. Open it and hand it in.`;
      const at = now.toISOString();
      const sent = await deliverNotificationsOnce(db, learners.filter((l: any) => !done.has(l.id)).map((l: any) => ({
        user_id: l.id, title, message, type: 'info', is_read: false, action_url: url,
        notification_channel: 'in_app', delivery_status: 'sent', sent_at: at, created_at: at, updated_at: at,
      })), { sourceType: 'assignment_reminder', sourceId: row.id, version: row.due_date });
      if (sent.error) throw new Error(sent.error);
      reminded += sent.createdUserIds.length;
      await Promise.allSettled(sent.createdUserIds.map((id) => sendPushNotification(id, { title, body: message, url })));
    } catch (cause) {
      failed += 1;
      console.error('[assignment reminder]', row.id, cause);
    }
  }
  return { assignments: due.length, reminded, failed };
}

/** The hour an exam starts in Nigeria, or nothing when only the day was given. */
export function examHour(start: string): string {
  const time = new Date(new Date(start).getTime() + 3_600_000).toISOString().slice(11, 16);
  return time === '00:00' || time === '01:00' ? '' : ` at ${clockWords(time)}`;
}

/** "You have an exam tomorrow", in the app and on the phone, only to learners who may sit it and have not. */
export async function remindExamsTomorrow(now = new Date()): Promise<{ exams: number; reminded: number; failed: number }> {
  const db = createAdminClient();
  const { from, to } = tomorrowInNigeria(now);
  const { data, error } = await allRows<any>(db.from('cbt_exams').select('*').eq('is_active', true).gte('start_date', from).lte('start_date', to));
  if (error) throw new Error(`Tomorrow's exams could not be read: ${error.message}`);
  // A school's own paper is only a mark sheet here; the school tells its learners itself.
  const exams = (data ?? []).filter((exam: any) => !exam.metadata?.host_assessment);

  let reminded = 0;
  let failed = 0;
  for (const exam of exams) {
    try {
      const learners = await resolveTargetStudents(db, { ...exam, school_name: null, metadata: { target_class_id: exam.metadata?.target_class_id } });
      const sat = await allRows<any>(db.from('cbt_sessions').select('id, user_id').eq('exam_id', exam.id));
      if (sat.error) throw new Error(sat.error.message);
      const done = new Set((sat.data ?? []).map((s: any) => s.user_id));
      const waiting = learners.filter((l: any) => !done.has(l.id));
      const mine: string[] = [];
      for (let i = 0; i < waiting.length; i += 10) {
        const open = await Promise.all(waiting.slice(i, i + 10).map(async (l: any) => {
          const profile = await loadCbtStudentProfile(db as any, l.id);
          return profile && cbtExamOpenTo(exam, await cbtViews(db as any, profile)) ? l.id : null;
        }));
        mine.push(...open.filter((id): id is string => !!id));
      }
      const url = '/dashboard/learning';
      const title = 'You have an exam tomorrow';
      const message = `"${exam.title}" is tomorrow${examHour(exam.start_date)}. Look over your lessons today.`;
      const at = now.toISOString();
      const sent = await deliverNotificationsOnce(db, mine.map((id) => ({
        user_id: id, title, message, type: 'info', is_read: false, action_url: url,
        notification_channel: 'in_app', delivery_status: 'sent', sent_at: at, created_at: at, updated_at: at,
      })), { sourceType: 'exam_reminder', sourceId: exam.id, version: exam.start_date });
      if (sent.error) throw new Error(sent.error);
      reminded += sent.createdUserIds.length;
      await Promise.allSettled(sent.createdUserIds.map((id) => sendPushNotification(id, { title, body: message, url })));
    } catch (cause) {
      failed += 1;
      console.error('[exam reminder]', exam.id, cause);
    }
  }
  return { exams: exams.length, reminded, failed };
}

type TargetAssignment = {
  id: string;
  class_id: string | null;
  course_id: string | null;
  program_id: string | null;
  school_id: string | null;
  school_name: string | null;
  metadata: Record<string, any>;
};

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

async function filterStudentsByAssignmentProgram(
  db: ReturnType<typeof createAdminClient>,
  assignment: TargetAssignment,
  students: any[],
) {
  let programId = assignment.program_id;
  if (!programId && assignment.course_id) {
    const { data: course, error } = await db
      .from('courses')
      .select('program_id')
      .eq('id', assignment.course_id)
      .maybeSingle();
    if (error) throw error;
    programId = course?.program_id ?? null;
  }
  if (!programId) return students;

  const studentIds = students.map((student) => student.id).filter(Boolean);
  if (studentIds.length === 0) return [];

  const [enrollmentResult, classResult] = await Promise.all([
    db
      .from('enrollments')
      .select('user_id')
      .eq('program_id', programId)
      .in('status', ['active', 'enrolled', 'approved'])
      .in('user_id', studentIds),
    db
      .from('classes')
      .select('id')
      .eq('program_id', programId)
      .in('id', students.map((student) => student.class_id).filter(Boolean)),
  ]);
  if (enrollmentResult.error) throw enrollmentResult.error;
  if (classResult.error) throw classResult.error;
  const enrollments = enrollmentResult.data;
  const classes = classResult.data;

  const eligibleUserIds = new Set((enrollments ?? []).map((row: any) => row.user_id));
  const eligibleClassIds = new Set((classes ?? []).map((row: any) => row.id));
  return students.filter((student) => (
    eligibleUserIds.has(student.id)
    || (student.class_id && eligibleClassIds.has(student.class_id))
  ));
}

async function activeStudentsByIds(db: ReturnType<typeof createAdminClient>, ids: string[]) {
  const uniqueIds = [...new Set(ids)].filter(Boolean);
  if (uniqueIds.length === 0) return [];

  const { data, error } = await db
    .from('portal_users')
    .select('id, full_name, email')
    .eq('role', 'student')
    .eq('is_active', true)
    .in('id', uniqueIds);

  if (error) {
    throw error;
  }
  return data ?? [];
}

async function resolveTargetStudents(db: ReturnType<typeof createAdminClient>, assignment: TargetAssignment) {
  if (assignment.metadata.work_mode === 'specific') {
    return activeStudentsByIds(db, stringList(assignment.metadata.target_student_ids));
  }

  if (assignment.metadata.work_mode === 'group') {
    const groups = Array.isArray(assignment.metadata.groups) ? assignment.metadata.groups : [];
    const ids = groups.flatMap((group: any) => stringList(group?.studentIds));
    return activeStudentsByIds(db, ids);
  }

  const targetClassId = assignment.class_id || assignment.metadata.target_class_id;
  if (targetClassId) {
    const { data, error } = await db
      .from('portal_users')
      .select('id, full_name, email, class_id')
      .eq('role', 'student')
      .eq('class_id', targetClassId)
      .eq('is_active', true);
    if (error) {
      throw error;
    }
    // Learners who attend this class beside their home class get the same notice.
    const { data: beside, error: besideError } = await db.from('class_term_rosters').select('student_id').eq('class_id', targetClassId).eq('status', 'active');
    if (besideError) throw besideError;
    const here = new Set((data ?? []).map((student) => student.id));
    const visitors: any[] = [];
    for (const student of await activeStudentsByIds(db, (beside ?? []).map((row: any) => row.student_id).filter((id: string) => id && !here.has(id)))) {
      if (await learnerInClass(db, student, targetClassId)) visitors.push({ ...student, class_id: targetClassId });
    }
    return filterStudentsByAssignmentProgram(db, assignment, [...await onlyHere(db, data ?? []), ...visitors]);
  }

  if (assignment.school_id || assignment.school_name) {
    let query = db
      .from('portal_users')
      .select('id, full_name, email')
      .eq('role', 'student')
      .eq('is_active', true);

    const filters: string[] = [];
    if (assignment.school_id) filters.push(`school_id.eq.${assignment.school_id}`);
    if (assignment.school_name) filters.push(`school_name.eq.${JSON.stringify(assignment.school_name)}`);
    query = (query as any).or(filters.join(','));

    const { data, error } = await allRows(query);
    if (error) {
      throw error;
    }
    return onlyHere(db, data ?? []);
  }

  if (assignment.course_id) {
    const { data: course, error: courseError } = await db
      .from('courses')
      .select('program_id')
      .eq('id', assignment.course_id)
      .maybeSingle();
    if (courseError) throw courseError;

    if (!course?.program_id) return [];

    const { data: enrollments, error } = await allRows(db
      .from('enrollments')
      .select('user_id')
      .eq('program_id', course.program_id));

    if (error) {
      throw error;
    }

    return onlyHere(db, await activeStudentsByIds(db, (enrollments ?? []).map((e: any) => e.user_id)));
  }

  return [];
}
