import { chatLink } from '@/lib/inbox/chat-link';
import { sendPushNotification } from '@/lib/push';

/** Several messages in a row are one knock on the door. */
const SAME_KNOCK = 10 * 60 * 1000;

/**
 * One line in the bell, and on the phone, for whoever a person has just written to.
 * A chat never has two unread lines: a new message moves its line back to the top.
 */
export async function tellReader(db: any, input: { userId: string | null | undefined; from: string | null | undefined; chatId: string; role?: string | null }) {
  if (!input.userId) return;
  try {
    const role = input.role ?? (await db.from('portal_users').select('role').eq('id', input.userId).maybeSingle()).data?.role;
    const link = chatLink(role, input.chatId);
    const { data: waiting, error } = await db.from('notifications').select('id, created_at').eq('user_id', input.userId).eq('action_url', link).eq('is_read', false)
      .order('created_at', { ascending: false }).limit(20);
    if (error) throw error;
    const now = new Date();
    if (waiting?.length && now.getTime() - new Date(waiting[0].created_at).getTime() < SAME_KNOCK) return;
    const at = now.toISOString();
    const title = `New message from ${input.from?.trim() || 'Rillcod'}`, message = 'Open it to read and reply.';
    const { error: addError } = await db.from('notifications').insert({ user_id: input.userId, type: 'info', title, message, action_url: link, is_read: false, created_at: at, updated_at: at });
    if (addError) throw addError;
    if (waiting?.length) await db.from('notifications').update({ is_read: true, read_at: at, updated_at: at }).in('id', waiting.map((row: any) => row.id));
    await sendPushNotification(input.userId, { title, body: message, url: link });
  } catch (cause) {
    console.error('[inbox/tell-reader]', cause);
  }
}

/** Everybody in the office hears about a message to the office, whoever is asked to answer it. */
export async function tellOffice(db: any, input: { from: string | null | undefined; chatId: string; writerId: string }) {
  const { data, error } = await db.from('portal_users').select('id').eq('role', 'admin').eq('is_active', true).neq('is_deleted', true);
  if (error) console.error('[inbox/tell-office]', error);
  await Promise.all((data ?? []).filter((person: any) => person.id !== input.writerId)
    .map((person: any) => tellReader(db, { userId: person.id, role: 'admin', from: input.from, chatId: input.chatId })));
}
