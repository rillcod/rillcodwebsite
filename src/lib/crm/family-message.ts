/** Messages to families that name their own child, so the family knows who is writing and why. */

export type FamilyChild = { name: string; school: string | null; className: string | null; left: boolean | null };
export type MessageTo = { full_name?: string | null; school_name?: string | null; family?: FamilyChild[] };

const list = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0] ?? '');
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';
const TITLE = /^(mr|mrs|ms|miss|dr|chief|engr|pastor|prof|alhaji|alhaja|barr|rev)\.?$/i;

/** "Mrs Grace Obi" stays "Mrs Grace Obi"; "Grace Obi" becomes "Grace". A stand-in name becomes "Parent". */
function greet(name: string | null | undefined): string {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length || /^(parent|guardian|unknown|\+?\d)/i.test(words[0])) return 'Parent';
  return TITLE.test(words[0]) ? words.join(' ') : words[0];
}

/** {parent}, {child}, {school} and {class}, each filled from what we know, with plain words when we do not. */
export function fillFor(text: string, to: MessageTo): string {
  const kids = to.family ?? [];
  const schools = [...new Set(kids.map((kid) => kid.school).filter(Boolean))] as string[];
  const classes = [...new Set(kids.map((kid) => kid.className).filter(Boolean))] as string[];
  const values: Record<string, string> = {
    parent: greet(to.full_name),
    child: list(kids.map((kid) => firstName(kid.name)).filter(Boolean)) || 'your child',
    school: list(schools) || to.school_name || 'school',
    class: classes.length === 1 ? classes[0] : 'class',
  };
  return text.replace(/\{(parent|child|school|class)\}/gi, (_, key: string) => values[key.toLowerCase()]);
}

export type ReadyMessage = { id: string; label: string; subject: string; body: string; followUp: number; past?: boolean };

const STOP = 'If you do not want these messages, reply STOP and we will not write again.';

export const READY_MESSAGES: ReadyMessage[] = [
  { id: 'come-back', label: 'Come back', past: true, followUp: 5, subject: '{child} is welcome back at Rillcod',
    body: `Hello {parent},\n\n{child} learnt coding with us at {school}, and we still think of {child} as one of our learners.\n\nThere is a place for {child} in our classes, even in a different school or at home. We can start from where {child} stopped.\n\nReply to this message and we will tell you the days and the price.\n\nRillcod Technologies\n\n${STOP}` },
  { id: 'new-programme', label: 'New programme', past: true, followUp: 5, subject: 'A new programme for {child}',
    body: `Hello {parent},\n\nWe are starting a new programme and thought of {child}, who learnt with us at {school}.\n\nProgramme: \nStarts: \nPrice: \n\nReply to this message to keep a place for {child}.\n\nRillcod Technologies\n\n${STOP}` },
  { id: 'how-is', label: 'Ask how they are', past: true, followUp: 7, subject: 'How is {child} doing?',
    body: `Hello {parent},\n\nWe hope {child} is well. {child} learnt coding with us at {school}.\n\nWhich school is {child} in now? If you would like {child} to keep learning, we can tell you what is near you or online.\n\nRillcod Technologies\n\n${STOP}` },
  { id: 'parent', label: 'See the result', followUp: 5, subject: "See {child}'s result",
    body: 'Hello {parent},\n\nThank you for letting {child} learn coding with us.\n\nYou can see the result any time at https://www.rillcod.com/result-check with the number on the card. It starts with RC.\n\nReply to this message if you need help.\n\nRillcod Technologies' },
  { id: 'invoice', label: 'About a payment', followUp: 3, subject: 'About your payment to Rillcod',
    body: 'Hello {parent},\n\nWe are writing about your payment for this term. If you have paid, please send us the receipt. If you need the invoice again, reply and we will send it.\n\nThank you.\n\nRillcod Technologies' },
  { id: 'reengage', label: 'Invite to join', followUp: 5, subject: 'Coding classes are open at Rillcod',
    body: `Hello {parent},\n\nOur coding classes are open for learners from Basic 1 to SS 3.\n\nReply to this message and we will tell you the days, the price and how to start.\n\nRillcod Technologies\n\n${STOP}` },
  { id: 'partnership', label: 'For a school', followUp: 3, subject: 'Coding classes for your school',
    body: 'Hello,\n\nThank you for speaking with Rillcod Technologies about coding, AI and robotics for {school}.\n\nPlease tell us a good day for a call or a visit. We will bring the plan for the term.\n\nRillcod Technologies' },
];
