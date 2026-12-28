import { notificationsService } from '@/services/notifications.service';
import { buildFeedbackAutoResponseEmail } from './rillcod-transactional-email';

/**
 * Sends the feedback auto-response email when outbound email is configured.
 * Set RESEND_API_KEY + RESEND_FROM_EMAIL (Resend) to enable delivery; otherwise logs only.
 */
export async function sendFeedbackAutoResponseEmail(
  to: string,
  text: string,
  opts?: {
    recipientName?: string;
    /** What the person wrote, shown back to them. */
    theirWords?: string;
    category?: string;
    caseId?: string;
    caseEventId?: string;
  }
): Promise<{ sent: boolean; reason?: string; provider?: string; providerMessageId?: string }> {
  const html = buildFeedbackAutoResponseEmail({
    recipientName: opts?.recipientName,
    reply: text,
    feedbackText: opts?.theirWords,
    category: opts?.category,
  });

  try {
    const dispatch = await notificationsService.sendExternalEmail({
      to,
      subject: 'We have your message',
      html,
      automated: true,
      eventType: 'feedback_auto_response',
      caseId: opts?.caseId,
      caseEventId: opts?.caseEventId,
      referenceId: opts?.caseId || opts?.caseEventId,
    });
    return {
      sent: true,
      provider: dispatch?.provider,
      providerMessageId: dispatch?.providerMessageId,
    };
  } catch (error) {
    console.error('[feedback] Central email delivery failed:', error);
    return { sent: false, reason: 'email_delivery_failed' };
  }
}
