import { onlyHere } from '@/lib/academic/standing';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { loadOfficeAutomationControls } from '@/lib/communication/automation-controls';
import { assertDispatched } from '@/lib/communication/flood-guard';
import { buildWeekDoneEmail } from '@/lib/email/rillcod-transactional-email';
import { createAdminClient } from '@/lib/supabase/admin';
import { partName } from '@/lib/academic/course-part';
import { notificationsService } from '@/services/notifications.service';

export type MilestoneDigestInput = {
  classId?: string | null;
  schoolId?: string | null;
  curriculumId?: string | null;
  termNumber: number;
  weekNumber: number;
  weekTopic?: string | null;
  courseTitle?: string | null;
  channels?: Array<'email' | 'whatsapp' | 'in_app'>;
};

const SMTP_FROM_EMAIL = process.env.SMTP_FROM_EMAIL || 'support@rillcod.com';

/**
 * Sends automated parent progress digests when a teacher completes a curriculum week milestone.
 * Supports Email, queued WhatsApp Outbox, and In-App Notifications.
 */
export async function triggerWeeklyMilestoneDigest(opts: MilestoneDigestInput): Promise<{
  success: boolean;
  notifiedParentsCount: number;
  whatsappQueuedCount: number;
  emailsSentCount: number;
}> {
  const admin = createAdminClient() as any;
  const channels = opts.channels ?? ['email', 'whatsapp', 'in_app'];

  // The week that was taught decides, so ticking several old weeks at once cannot flood a family.
  const controls = await loadOfficeAutomationControls(admin);
  const { weeks } = controls.timings.week_done;
  if (!controls.week_done_enabled || (weeks.length && !weeks.includes(opts.weekNumber))) {
    return { success: true, notifiedParentsCount: 0, whatsappQueuedCount: 0, emailsSentCount: 0 };
  }

  // 1. Resolve student parent details either by classId or schoolId
  // A learner's class is portal_users.class_id. `students` has no class_id and
  // `class_enrollments` has never existed, so both halves of this lookup were
  // rejected by the database — the embed with "column students_1.class_id does
  // not exist", the roster with "Could not find the table
  // public.class_enrollments". The errors were discarded, studentQuery matched
  // nobody, and the digest reported success having messaged no one. A parent
  // notifier that silently notifies nobody looks identical to a quiet week.
  let studentQuery = admin.from('portal_users').select(`
    id,
    full_name,
    student_id,
    school_id,
    class_id,
    students!portal_users_student_id_fkey (
      id,
      parent_name,
      parent_phone,
      parent_email
    )
  `).eq('role', 'student');

  if (opts.classId) {
    // Filtered directly rather than via a roster round-trip. The old code fell
    // back to the whole school when the roster came back empty, which for a
    // caller that named one class is worse than sending nothing: every parent
    // in the school would get a digest about another class's week.
    studentQuery = studentQuery.eq('class_id', opts.classId);
  } else if (opts.schoolId) {
    studentQuery = studentQuery.eq('school_id', opts.schoolId);
  }

  const { data: everyone, error: studentErr } = await allRows<any>(studentQuery);
  // A family whose child left, or has not come back, is not told that the child finished this week.
  const students = studentErr ? [] : await onlyHere<any>(admin, everyone ?? []);

  if (!students.length) {
    return { success: true, notifiedParentsCount: 0, whatsappQueuedCount: 0, emailsSentCount: 0 };
  }

  const termLabel = partName(opts.termNumber);
  const topicSuffix = opts.weekTopic ? ` — *${opts.weekTopic}*` : '';
  const courseName = opts.courseTitle ?? 'Curriculum';

  let emailsSent = 0;
  let whatsappQueued = 0;

  for (const student of students) {
    const studentInfo = Array.isArray(student.students) ? student.students[0] : student.students;
    const parentPhone = studentInfo?.parent_phone;
    const parentEmail = studentInfo?.parent_email;
    const parentName = studentInfo?.parent_name || 'Parent';
    const studentName = student.full_name || 'Your child';

    // A. WhatsApp Message via whatsapp_outbox queue
    if (channels.includes('whatsapp') && parentPhone) {
      const cleanPhone = String(parentPhone).replace(/\D+/g, '').replace(/^0/, '234');
      const waText = `✅ *Rillcod Technologies Milestone Update*\n\nDear ${parentName},\n${studentName} has completed *${termLabel} Week ${opts.weekNumber}* in *${courseName}*${topicSuffix}.\n\nGreat milestone progress! 🎉`;
      
      try {
        await admin.from('whatsapp_outbox').insert({
          phone_number: cleanPhone,
          message_text: waText,
          // 'queued', not 'pending': the outbox permits queued, processing,
          // retry, sent, delivered, read, failed and cancelled, and nothing
          // else. 'pending' failed the insert every time, and this is the only
          // code that writes to this table — so no milestone message has ever
          // reached a parent by WhatsApp. It sat behind the two broken queries
          // above, which meant the digest found no parents to message in the
          // first place and never reached this line to fail at it.
          status: 'queued',
          metadata: {
            type: 'milestone_digest',
            student_id: student.id,
            week_number: opts.weekNumber,
          },
          created_at: new Date().toISOString(),
        });
        whatsappQueued++;
      } catch (err) {
        console.error('[milestone-digest] whatsapp enqueue failed:', err);
      }
    }

    // B. Email Notification
    if (channels.includes('email') && parentEmail) {
      const subject = `🎉 ${studentName} completed Week ${opts.weekNumber} — ${courseName}`;
      const htmlBody = buildWeekDoneEmail({ parentName: studentInfo?.parent_name, childName: student.full_name, part: termLabel, week: opts.weekNumber, topic: opts.weekTopic, course: courseName });

      try {
        assertDispatched(await notificationsService.sendExternalEmail({
          to: parentEmail,
          subject,
          html: htmlBody,
          fromName: 'Rillcod Technologies',
          fromEmail: SMTP_FROM_EMAIL,
        }));
        emailsSent++;
      } catch (err) {
        console.error('[milestone-digest] email send failed:', err);
      }
    }

    // C. In-App Parent Notification
    if (channels.includes('in_app')) {
      try {
        const now = new Date().toISOString();
        await admin.from('notifications').insert({
          user_id: student.id,
          title: `Week ${opts.weekNumber} Completed: ${courseName}`,
          message: `${studentName} completed ${termLabel} Week ${opts.weekNumber}${opts.weekTopic ? ` (${opts.weekTopic})` : ''}.`,
          type: 'success',
          action_url: '/dashboard/my-children',
          is_read: false,
          created_at: now,
          updated_at: now,
        });
      } catch (err) {
        console.error('[milestone-digest] in-app notification failed:', err);
      }
    }
  }

  return {
    success: true,
    notifiedParentsCount: students.length,
    whatsappQueuedCount: whatsappQueued,
    emailsSentCount: emailsSent,
  };
}
