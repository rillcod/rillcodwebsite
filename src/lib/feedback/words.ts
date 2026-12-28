import type { FeedbackType } from './validation';

export const KIND_WORDS: Record<string, string> = { question: 'Question', complaint: 'Problem', suggestion: 'Idea', praise: 'Thank you' };
export const KINDS: Array<{ key: FeedbackType; label: string; ask: string }> = [
  { key: 'question', label: 'A question', ask: 'What do you want to know?' },
  { key: 'complaint', label: 'A problem', ask: 'What went wrong? Say which child or class, if it is about one.' },
  { key: 'suggestion', label: 'An idea', ask: 'What could we do better?' },
  { key: 'praise', label: 'A thank you', ask: 'What did you like?' },
];

/** What the writer sees, and what the office sees. */
export const STATE_FOR_WRITER: Record<string, string> = { new: 'We have it', reopened: 'We are looking again', in_progress: 'We are working on it', resolved: 'Answered', closed: 'Closed' };
export const STATE_FOR_OFFICE: Record<string, string> = { active: 'To answer', new: 'New', reopened: 'Needs help again', in_progress: 'Being handled', resolved: 'Answered', closed: 'Closed', all: 'All' };
export const isOpen = (status: string) => ['new', 'reopened', 'in_progress'].includes(status);

/** The first line of the message stands as its subject, so nobody types it twice. */
export function subjectFrom(message: string): string {
  const first = message.trim().split(/\n|(?<=[.?!])\s/)[0].replace(/\s+/g, ' ').trim();
  if (first.length <= 80) return first;
  const cut = first.slice(0, 80);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 40 ? cut.lastIndexOf(' ') : 80)}…`;
}
