/**
 * Ready messages for WhatsApp groups and newsletters. One rule: words in [square brackets] are gaps.
 * The system fills the gaps it knows. The writer is asked only for the rest.
 */
export type Values = Record<string, string>;
const GAP = /\[([^\]\n]{2,60})\](?!\()/g;

export function gapsIn(...texts: string[]): string[] {
  return [...new Set([...texts.join('\n').matchAll(GAP)].map((match) => match[1].trim()))];
}
export function fillGaps(text: string, values: Values): string {
  return text.replace(GAP, (whole, name: string) => values[name.trim()]?.trim() || whole);
}
export type GapKind = 'date' | 'time' | 'long' | 'text';
export const gapKind = (gap: string): GapKind => (/\b(date|day)\b/i.test(gap) ? 'date' : /\btime\b/i.test(gap) ? 'time' : /^(what|topics|message)\b/i.test(gap) ? 'long' : 'text');
/** What a date or time box gives, in the words parents read. */
export function sayGap(gap: string, typed: string): string {
  const kind = gapKind(gap);
  if (kind === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(typed)) return new Date(`${typed}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(',', '');
  if (kind === 'time' && /^\d{2}:\d{2}$/.test(typed)) { const [h, m] = typed.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'pm' : 'am'}`; }
  return typed;
}

export type ReadyMessage = { id: string; label: string; kind: string; text: string; /** Offered only when the system has this fact. */ needs?: string };
export const READY_MESSAGES: readonly ReadyMessage[] = [
  { id: 'newsletter', label: 'Our newsletter', kind: 'News and results', needs: 'newsletter link', text: 'Dear parents, our newsletter is ready: *[newsletter title]*.\n\nRead it here: [newsletter link]' },
  { id: 'results', label: 'Results are ready', kind: 'News and results', text: 'Dear parents, the Rillcod results for *[term]* are ready.\n\n1. Open [results page]\n2. Type the code on your child’s Rillcod card. It starts with RC.\n\nNo card or code? Reply here and the teacher will help you.' },
  { id: 'learnt', label: 'What the children learnt', kind: 'News and results', text: 'Dear parents, this is what your children learnt with Rillcod:\n\n[topics learnt]\n\nAsk your child to show you one thing they made.' },
  { id: 'work', label: 'Home practice reminder', kind: 'Lessons', text: 'Dear parents, please remind your child to finish the Rillcod home practice before *[last day]*.\n\nIt is on their page at rillcod.com. A child with no phone or computer can do it in an exercise book.' },
  { id: 'starts', label: 'Lessons begin again', kind: 'Lessons', text: 'Dear parents, Rillcod lessons at [school] begin again on *[first day of next term]*.\n\nPlease let your child come with a notebook and a pen. We look forward to seeing them.' },
  { id: 'tests', label: 'Test or examination', kind: 'Lessons', text: 'Dear parents, the Rillcod *[test or examination]* is on *[test date]*.\n\nPlease help your child look over their notes for a short time each evening, and come on time.' },
  { id: 'changed', label: 'Lesson day has changed', kind: 'Lessons', text: 'Dear parents, the next Rillcod lesson for [class] is now on *[new day]* at *[new time]*.\n\nWe are sorry for the change. Thank you.' },
  { id: 'ends', label: 'Term has ended', kind: 'Lessons', text: 'Dear parents, thank you for a good term with Rillcod at [school].\n\nLessons begin again on *[first day of next term]*. We wish you and your family a happy holiday.' },
  { id: 'fee', label: 'Fee for the term', kind: 'Fees', text: 'Dear parents, the Rillcod fee for the term is *[fee]* for each child.\n\n[how to pay]\n\nIf you have paid already, thank you.' },
  { id: 'event', label: 'You are invited', kind: 'Events', text: 'Dear parents, you are invited to *[name of the event]*.\n\nDate: [event date]\nTime: [start time]\nPlace: [place]\n\nYour child will be happy to see you there.' },
  { id: 'meeting', label: 'Parents’ meeting', kind: 'Events', text: 'Dear parents, we will hold a meeting for Rillcod parents on *[meeting date]* at *[start time]*.\n\nPlace: [place]\n\nPlease reply here if you can come.' },
  { id: 'join', label: 'Send us your number', kind: 'Joining', needs: 'join link', text: 'Dear parents, please open this link and type your child’s name and your WhatsApp number, so we can always reach you:\n\n[join link]' },
  { id: 'early', label: 'No lesson today', kind: 'Urgent', text: 'Dear parents, there is no Rillcod lesson today at [school] because of [reason].\n\nThe next lesson is on *[next lesson day]*.' },
  { id: 'urgent', label: 'Urgent message', kind: 'Urgent', text: '*Please read this now*\n\n[message]\n\nQuestions? Call [office phone].' },
];

export const NEWSLETTER_STARTERS = [
  {
    id: 'news', label: 'Monthly news', about: 'What the children learnt, praise and dates', title: 'Rillcod news for [month]',
    content: 'Dear Parents and Guardians,\n\n## What the children learnt\n\n[topics learnt]\n\n## Well done\n\n[children or classes to praise]\n\n## Coming up\n\n[what is coming next]\n\nThank you for learning with us.',
  },
  {
    id: 'resumption', label: 'New term begins', about: 'First day and what to bring', title: 'Welcome back to Rillcod lessons',
    content: 'Dear Parents and Guardians,\n\nWe hope you had a good holiday. Rillcod lessons at [school] begin again on **[first day of next term]**.\n\n## What to bring\n\n- A notebook and a pen\n- [what else to bring]\n\n## What the children will learn\n\n[topics for the new term]\n\nPlease call us if you have any question.',
  },
  {
    id: 'exams', label: 'Tests and examination', about: 'The dates, and how to help at home', title: 'Test and examination dates',
    content: 'Dear Parents and Guardians,\n\nHere are the Rillcod dates for this term.\n\n- First Test: **[first test date]**\n- Second Test: **[second test date]**\n- Examination: **[examination date]**\n\nPlease help your child look over their notes for a short time each evening, and make sure they come on time.\n\nThank you.',
  },
  {
    id: 'event', label: 'Event invitation', about: 'Date, time and place', title: 'You are invited: [name of the event]',
    content: 'Dear Parents and Guardians,\n\nYou are warmly invited to **[name of the event]**, where our learners will show what they have made.\n\n- Date: [event date]\n- Time: [start time]\n- Place: [place]\n\nWe look forward to seeing you.',
  },
  {
    id: 'holiday', label: 'End of term', about: 'Results and when lessons begin again', title: 'The end of [term]',
    content: 'Dear Parents and Guardians,\n\nThank you for a good term. Rillcod lessons at [school] begin again on **[first day of next term]**.\n\n## What the children learnt\n\n[topics learnt]\n\n## Results\n\nWhen the results are ready, open [results page] and type the code on your child’s Rillcod card.\n\nWe wish you and your family a happy holiday.',
  },
] as const;

export interface ShareableWork {
  id: string; title: string; description: string | null; instructions: string | null; due_date: string | null;
  metadata?: { target_class_name?: string } | null; courses?: { id: string; title: string } | null;
}
/** One piece of home practice as a WhatsApp message. */
export function workMessage(work: ShareableWork): string {
  const due = work.due_date ? new Date(work.due_date).toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' }) : '';
  return [
    `*Home practice: ${work.title}*`,
    work.metadata?.target_class_name && `Class: ${work.metadata.target_class_name}`,
    due && `Finish by: ${due}`,
    work.description && `\n${work.description}`,
    work.instructions && `\n*What to do*\n${work.instructions}`,
    '\nYour child can open it on their page at rillcod.com and hand it in there.',
  ].filter(Boolean).join('\n');
}
