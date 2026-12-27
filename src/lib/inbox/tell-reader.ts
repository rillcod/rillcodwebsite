/**
 * One line in the bell for whoever a person has just written to.
 * While an earlier line about the same chat is still unread, no second one is added.
 */
export async function tellReader(db: any, input: { userId: string | null | undefined; from: string | null | undefined; chatId: string }) {
  if (!input.userId) return;
  try {
    const { data: reader } = await db.from('portal_users').select('role').eq('id', input.userId).maybeSingle();
    const link = chatLink(reader?.role, input.chatId);
    const { data: waiting, error } = await db.from('notifications').select('id').eq('user_id', input.userId).eq('action_url', link).eq('is_read', false).limit(1);
    if (error || waiting?.length) return;
    const now = new Date().toISOString();
    await db.from('notifications').insert({
      user_id: input.userId, type: 'info', title: `New message from ${input.from?.trim() || 'Rillcod'}`,
      message: 'Open it to read and reply.', action_url: link, is_read: false, created_at: now, updated_at: now,
    });
  } catch (cause) {
    console.error('[inbox/tell-reader]', cause);
  }
}

export const chatLink = (role: string | null | undefined, chatId: string) => role === 'admin'
  ? `/dashboard/office?workspace=inbox&section=chats&conversation=${chatId}`
  : `/dashboard/inbox?conversation=${chatId}`;
