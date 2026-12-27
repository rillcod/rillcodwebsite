/** One chat in the Inbox. `office` is the chat with the Rillcod office (in the app and on WhatsApp); the others are between two people. */
export type ChatKind = 'office' | 'parent' | 'student' | 'school';
export const PRIVATE_KINDS = ['parent', 'student', 'school'] as const;
export type PrivateKind = (typeof PRIVATE_KINDS)[number];

export type InboxChat = {
  id: string;
  kind: ChatKind;
  name: string;
  /** A short grey line: who this is. "Parent of Ada · Gabus". */
  about: string;
  role: string;
  last_at: string;
  last_words: string;
  unread: number;
  /** Only looking on: the chat belongs to other people. */
  watching: boolean;
  phone?: string | null;
  email?: string | null;
  person_id?: string | null;
  school?: string | null;
  /** Office chats, staff only. */
  answered_by?: string | null;
  answered_by_name?: string | null;
  stopped?: boolean;
};

export type ChatMessage = {
  id: string;
  mine: boolean;
  /** Who wrote it, shown when more than one person may answer. */
  from?: string | null;
  body: string;
  at: string;
  /** sent: on WhatsApp. app: only in the app. waiting: WhatsApp did not take it. */
  state: 'sent' | 'seen' | 'app' | 'waiting';
};

export type InboxPerson = {
  id: string;
  name: string;
  role: string;
  about: string;
  phone?: string | null;
  email?: string | null;
  /** An existing chat with a number that has no account. */
  chat_id?: string;
};

const ROLE_WORDS: Record<string, string> = { parent: 'Parent', student: 'Learner', teacher: 'Teacher', school: 'School', admin: 'Office', external: 'Not on the app' };
export const roleWord = (role?: string | null) => ROLE_WORDS[role ?? ''] ?? 'Contact';
export const aboutLine = (...parts: Array<string | null | undefined>) => parts.map((part) => part?.trim()).filter(Boolean).join(' · ');

/** Nigerian numbers in the one form WhatsApp uses: 0803… and +234 803… both become 234803…. */
export function chatPhone(value?: string | null): string | null {
  const digits = String(value ?? '').replace(/\D/g, '');
  const full = /^0\d{10}$/.test(digits) ? `234${digits.slice(1)}` : digits;
  return full.length >= 10 && full.length <= 15 ? full : null;
}
