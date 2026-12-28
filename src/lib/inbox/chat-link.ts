/** Where one chat opens for the person reading it. */
export const chatLink = (role: string | null | undefined, chatId: string) => role === 'admin'
  ? `/dashboard/office?workspace=inbox&section=chats&conversation=${chatId}`
  : `/dashboard/inbox?conversation=${chatId}`;
