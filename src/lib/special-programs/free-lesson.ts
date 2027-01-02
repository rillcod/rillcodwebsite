import { SMTP_FROM_EMAIL, SMTP_FROM_NAME } from '@/config/brand';
import { buildRillcodTransactionalEmailHtml, escapeHtml } from '@/lib/email/rillcod-transactional-email';
import { notificationsService } from '@/services/notifications.service';
import { askOffice } from '@/lib/programmes/own-learner';

type FreeLesson = { id: string; child: string; parent: string; email: string; phone: string; teacherId: string; when: string; title: string };

/** Tells the family, the office and the teacher about a free first lesson. The booking stands even if a message fails. */
export async function tellAboutFreeLesson(db: any, lesson: FreeLesson): Promise<void> {
  const note = { title: `Free lesson: ${lesson.child}`, message: `${lesson.when}, Nigerian time. ${lesson.title}. Parent: ${lesson.parent}, ${lesson.phone}. Send the family the lesson link before it starts.` };
  const done = await Promise.allSettled([
    askOffice(db, { key: `free-lesson:${lesson.id}`, ...note, url: '/dashboard/special-programs' }),
    db.from('notifications').insert({ user_id: lesson.teacherId, ...note, type: 'info', is_read: false, action_url: '/dashboard/live-sessions', external_id: `free-lesson:${lesson.id}:teacher` })
      .then(({ error }: { error: { message: string } | null }) => { if (error) throw new Error(error.message); }),
    notificationsService.sendExternalEmail({
      to: lesson.email, fromName: SMTP_FROM_NAME, fromEmail: SMTP_FROM_EMAIL,
      subject: `${lesson.child}'s free lesson is booked`,
      html: buildRillcodTransactionalEmailHtml({
        eyebrow: 'Online classes', title: 'The free lesson is booked',
        bodyHtml: `<p>Dear ${escapeHtml(lesson.parent)},</p><p>${escapeHtml(lesson.child)} has a free first lesson with a Rillcod teacher. We will send the link to your WhatsApp before it starts. There is nothing to pay.</p>`,
        summaryRows: [{ label: 'Learner', value: lesson.child }, { label: 'When', value: `${lesson.when}, Nigerian time` }, { label: 'What you need', value: 'A laptop, internet and earphones' }],
        footerNote: 'If the time no longer suits you, reply to this email and we will change it.',
      }),
    }),
  ]);
  done.forEach((d) => { if (d.status === 'rejected') console.error('[free lesson] a message was not sent:', d.reason); });
}
