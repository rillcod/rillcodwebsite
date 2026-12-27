import type { SupabaseClient } from '@supabase/supabase-js';
import { isInAppEmail } from '@/lib/email/rillcod-transactional-email';
import { loadOfficeAutomationControls } from '@/lib/communication/automation-controls';
import { loadRules } from '@/lib/config/platform-rules';

/**
 * The one check every automatic message passes before it leaves, whichever job wrote it.
 *
 * Each job already tries not to repeat itself, but that memory lived in a cache which can
 * be emptied or unreachable, and then nothing stood between a faulty job and a family's
 * inbox. This reads the delivery log in the database, so it holds after a restart too.
 */
export type HeldReason = 'all_paused' | 'channel_off' | 'same_message' | 'daily_limit';

export const HELD_REASON_TEXT: Record<HeldReason, string> = {
  all_paused: 'Held: automatic messages are switched off.',
  channel_off: 'Held: this kind of automatic message is switched off in Settings.',
  same_message: 'Held: this person already got the same message today.',
  daily_limit: 'Held: this person already got the most messages allowed in a day.',
};

/**
 * Answers to something the person just did (codes, logins, receipts, "we got your message")
 * and results a member of staff published. These always go: holding one leaves someone stuck.
 */
const ALWAYS_SEND = /verification code|access codes?\b|password|portal login|log ?in (details|credentials)|access (card|details)|receipt|payment confirmed|payment proof|statement|invoice|registration|enrolment request|certificate\b.*\bready|progress report|performance report|^received|we received|support ticket|acknowledgement|rillcod response|parent account|portal is active|you're activated|unsubscribed/i;
/** Chasing someone is never an answer to them, even when it names an invoice. */
const CHASING = /remind|overdue|outstanding/i;

export function alwaysSends(subject: string | null | undefined): boolean {
  const text = subject ?? '';
  return ALWAYS_SEND.test(text) && !CHASING.test(text);
}

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function heldReason(input: {
  paused: boolean;
  /** Automatic emails, or automatic WhatsApp messages, are switched off in Settings. */
  channelOff?: boolean;
  limit: number;
  subject: string;
  /** Subjects of automatic messages this person was sent in the last day. */
  sentToday: string[];
}): HeldReason | null {
  if (alwaysSends(input.subject)) return null;
  if (input.paused) return 'all_paused';
  if (input.channelOff) return 'channel_off';
  if (input.sentToday.some((s) => sameText(s, input.subject))) return 'same_message';
  if (input.sentToday.filter((s) => !alwaysSends(s)).length >= input.limit) return 'daily_limit';
  return null;
}

/** Null means send it. `subject` is the first line of the text for channels without one. */
export async function checkFlood(
  db: SupabaseClient<any>,
  message: { channel: 'email' | 'whatsapp'; recipient: string; subject: string; automated?: boolean },
): Promise<HeldReason | null> {
  if (message.automated === false || !message.recipient || alwaysSends(message.subject)) return null;
  // Our own office inbox must receive everything.
  if (message.channel === 'email' && isOfficeInbox(message.recipient)) return null;
  try {
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const log = db.from('communication_delivery_log')
        .select('metadata')
        .eq('channel', message.channel)
        .eq('recipient', message.recipient)
        .eq('automated', true)
        .in('status', ['sent', 'delivered', 'read'])
        .gte('created_at', dayAgo)
        .limit(100);
    const [controls, rules, { data, error }] = await Promise.all([
      loadOfficeAutomationControls(db), loadRules(db, 'lms.ops.communication'), log,
    ]);
    if (error) throw new Error(error.message);
    return heldReason({
      paused: !controls.automatic_messages_enabled,
      channelOff: message.channel === 'email' ? !rules.allow_email_notifications : !rules.allow_whatsapp_notifications,
      limit: controls.messages_per_person_per_day,
      subject: message.subject,
      sentToday: (data ?? []).map((row: { metadata: { subject?: string } | null }) => String(row.metadata?.subject ?? '')),
    });
  } catch (error) {
    // The log is unreadable, so a flood cannot be ruled out, but neither can a message
    // somebody needs. One message goes; the next job run checks again.
    console.error('[flood-guard] could not check, letting the message through:', error);
    return null;
  }
}

function isOfficeInbox(email: string): boolean {
  const address = email.trim().toLowerCase();
  return address.endsWith('@rillcod.com') && !isInAppEmail(address);
}

/** The first line of a WhatsApp text, which is how repeats of it are recognised. */
export function firstLine(text: string | null | undefined): string {
  return String(text ?? '').trim().split('\n')[0].slice(0, 160);
}

/** A held reminder must not be counted as delivered, or the job would never try it again. */
export function assertDispatched(result: { providerMessageId?: string } | null | undefined): void {
  if (result?.providerMessageId?.startsWith('suppressed:')) throw new Error('Not sent: held or not a real inbox.');
}
