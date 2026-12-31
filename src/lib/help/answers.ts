import { brandContact } from '@/config/brand';

/**
 * The one list of ready answers. The website, the WhatsApp helper, the automatic WhatsApp reply and
 * the Help page all read it, so a family never gets two different answers. Only facts that are true
 * and pages that open belong here: no prices, no dates and no promise of how fast we reply.
 */
export type HelpAnswer = {
  id: string;
  ask: string;
  say: string;
  link?: { href: string; label: string };
  /** Words people use for it. A phrase counts for more than a single word. */
  words: string[];
  /** Shown before anything is typed. */
  common?: boolean;
};

export const HELP_ANSWERS: HelpAnswer[] = [
  {
    id: 'result', common: true, ask: 'How do I see my child’s result?',
    say: 'Open the result page and type the code on your child’s Rillcod card. The result shows once the teacher has released it.',
    link: { href: '/result-check', label: 'Check a result' },
    words: ['result', 'report', 'report card', 'score', 'grade', 'mark', 'performance', 'progress', 'check result', 'see result', 'position'],
  },
  {
    id: 'card', ask: 'I do not have my child’s card or code',
    say: 'Ask the Rillcod teacher at your child’s school, or write to us with your child’s full name, school and class.',
    words: ['card', 'code', 'lost card', 'no card', 'no code', 'card code', 'lost code', 'id card', 'card number'],
  },
  {
    id: 'password', common: true, ask: 'I cannot sign in or I forgot my password',
    say: 'Open the password page and type the email or login you use. For a learner, the link goes to the parent joined to them. If there is no parent yet, the class teacher is told and gives a new password.',
    link: { href: '/reset-password', label: 'Get a new password' },
    words: ['password', 'login', 'log in', 'sign in', 'forgot', 'forget', 'forgot password', 'cannot login', 'cannot log in', 'cannot sign in', 'access', 'reset', 'username', 'locked'],
  },
  {
    id: 'join-child', common: true, ask: 'How do I add my child to my account?',
    say: 'Type the code on your child’s card, then check the name and add them. After that you see their results and home practice in one place.',
    link: { href: '/parent-claim', label: 'Add your child' },
    words: ['add child', 'add my child', 'link child', 'cannot see my child', 'see my child', 'my child is missing', 'parent account', 'create account', 'open account', 'another child', 'second child'],
  },
  {
    id: 'pay', common: true, ask: 'How do I pay?',
    say: 'If your child’s school collects the money with the school fees, please pay the school. If we sent you an invoice or a payment link, open it: it shows the amount and how to pay. When you sign in, your payments page has it too.',
    link: { href: '/dashboard/my-payments', label: 'Open my payments' },
    words: ['pay', 'payment', 'fee', 'fees', 'bill', 'invoice', 'cost', 'price', 'amount', 'balance', 'transfer', 'paystack', 'how much', 'account number', 'bank'],
  },
  {
    id: 'receipt', ask: 'I have paid. How do I send the receipt?',
    say: 'Sign in and open your payments page, then add the receipt number or a photo of it. You can also send the photo to us on WhatsApp with your child’s full name and school.',
    link: { href: '/dashboard/my-payments', label: 'Add a receipt' },
    words: ['receipt', 'have paid', 'already paid', 'paid already', 'i paid', 'send receipt', 'proof of payment', 'teller', 'payment not showing'],
  },
  {
    id: 'join', common: true, ask: 'How do I register my child?',
    say: 'Fill the form with your child’s name, age and school. We then tell you the right class and the next step.',
    link: { href: '/student-registration', label: 'Register a learner' },
    words: ['register', 'registration', 'enrol', 'enroll', 'enrolment', 'admission', 'join', 'sign up', 'signup', 'new student', 'start class', 'interested', 'online class', 'join class'],
  },
  {
    id: 'school', common: true, ask: 'How can our school work with Rillcod?',
    say: 'Fill the school form. We read it, then talk with you about your classes, your timetable and the terms.',
    link: { href: '/school-registration', label: 'Tell us about your school' },
    words: ['partner', 'partnership', 'our school', 'my school', 'proposal', 'principal', 'proprietor', 'proprietress', 'head teacher', 'agreement', 'demo', 'bring rillcod'],
  },
  {
    id: 'learn', ask: 'What do children learn?',
    say: 'Coding, building websites and games, robotics and using AI safely, step by step for each age. The programmes page shows them.',
    link: { href: '/programs', label: 'See the programmes' },
    words: ['learn', 'teach', 'course', 'courses', 'programme', 'program', 'subject', 'coding', 'robotics', 'python', 'scratch', 'web design', 'curriculum', 'what age', 'age'],
  },
  {
    id: 'practice', ask: 'Where is the home practice?',
    say: 'Sign in as the learner and open Assignments. The work, the day to hand it in and the teacher’s answer are all there.',
    link: { href: '/dashboard/assignments', label: 'Open the work' },
    words: ['home practice', 'homework', 'home work', 'assignment', 'assignments', 'submit', 'submission', 'hand in', 'project', 'deadline', 'due date'],
  },
  {
    id: 'exam', ask: 'A question about a test or an exam',
    say: 'Sign in as the learner to take a test or see the mark once it is released. If a mark looks wrong, write to us with your child’s full name, class and the name of the test. The teacher will check it.',
    link: { href: '/dashboard/cbt', label: 'Open tests and exams' },
    words: ['exam', 'exams', 'test', 'cbt', 'quiz', 'wrong mark', 'wrong score', 'wrong answer', 'marked wrong', 'examination', 'retake'],
  },
  {
    id: 'times', ask: 'When is my child’s class?',
    say: 'Each school has its own days and times. Sign in to see your child’s timetable, or ask their class teacher.',
    link: { href: '/dashboard/timetable', label: 'Open the timetable' },
    words: ['timetable', 'schedule', 'what time', 'what day', 'when is class', 'class time', 'class day', 'resume', 'resumption', 'next class'],
  },
  {
    id: 'away', ask: 'My child is absent or has left',
    say: 'Please tell the class teacher, or write to us with your child’s full name, school and class so that we can correct the list.',
    words: ['absent', 'sick', 'left the school', 'has left', 'changed school', 'withdraw', 'stop class', 'moved school', 'travelled', 'miss class', 'missed class'],
  },
  {
    id: 'wrong-details', ask: 'My child’s name or class is wrong',
    say: 'Write to us with the wrong name or class, the right one and the school. We will correct it.',
    words: ['wrong name', 'wrong class', 'wrong spelling', 'spelling', 'correct name', 'change name', 'wrong details', 'name is wrong', 'class is wrong', 'not my child'],
  },
  {
    id: 'certificate', ask: 'How do I check a certificate?',
    say: 'Open the certificate page and type the number on the certificate.',
    link: { href: '/verify', label: 'Check a certificate' },
    words: ['certificate', 'certificates', 'verify', 'genuine'],
  },
  {
    id: 'reach', ask: 'How do I reach a person?',
    get say() { return `Call ${brandContact.phoneShort}, write to us on WhatsApp on the same number, or send an email to ${brandContact.email}. Our office is at ${brandContact.addressShort}, open ${brandContact.hours}.`; },
    words: ['call', 'phone', 'phone number', 'address', 'office', 'location', 'where are you', 'email', 'speak to', 'talk to', 'human', 'person', 'contact', 'visit'],
  },
];

const FILLER = new Set('a an and are as at be been but by can could did do does for from get had has have hello hi how i in is it its me my of on or our please she he her his so than that the their them then there they this to us want was we were what when where which who why will with would you your am not no cant cannot dont'.split(' '));

const tidy = (text: string) => text.toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** "results", "paying" and "registered" find "result", "pay" and "register". */
const root = (word: string) => (word.length > 4 ? word.replace(/(ations?|ing|ed|es|s)$/, '') : word.replace(/^(\w{3,})s$/, '$1'));
const stem = (text: string) => tidy(text).split(' ').filter(Boolean).map(root);

const INDEX = HELP_ANSWERS.map((answer) => ({
  answer,
  phrases: answer.words.filter((word) => word.includes(' ')).map((word) => ` ${stem(word).join(' ')} `),
  words: new Set(answer.words.filter((word) => !word.includes(' ')).map((word) => root(tidy(word)))),
}));

/** The ready answers that fit what was written, best first. Nothing when we are not sure. */
export function findAnswers(text: string, most = 3): HelpAnswer[] {
  const said = stem(text);
  if (!said.length) return [];
  const line = ` ${said.join(' ')} `;
  const useful = new Set(said.filter((word) => !FILLER.has(word)));
  const scored = INDEX.map(({ answer, phrases, words }) => {
    let points = 0;
    for (const phrase of phrases) if (line.includes(phrase)) points += 4;
    for (const word of useful) if (words.has(word)) points += 2;
    // While somebody is still typing the last word.
    const last = said[said.length - 1];
    if (last.length >= 3 && !words.has(last) && [...words].some((word) => word.startsWith(last))) points += 1;
    return { answer, points };
  }).filter((row) => row.points > 0).sort((a, b) => b.points - a.points);
  // A weak match beside a strong one only confuses.
  return scored.filter((row) => row.points >= scored[0].points / 2).slice(0, most).map((row) => row.answer);
}

/** Upset people, and matters about a child's safety, go to a person and not to a ready answer. */
export const needsAPerson = (text: string) =>
  /\b(complain\w*|refund|unhappy|angry|disappoint\w*|terrible|scam|fraud|cheat\w*|rude|abus\w*|harass\w*|bull(?:y|ied|ying)|hurt|beat\w*|touch\w*|unsafe|police|lawyer)\b/i.test(text);

/** The answer as plain WhatsApp text, with the full web address. */
export function answerAsText(answer: HelpAnswer): string {
  return answer.link ? `${answer.say}\n\n${answer.link.label}: ${brandContact.siteUrl}${answer.link.href}` : answer.say;
}

/** What the automatic WhatsApp reply says. Null means stay quiet and let a person read it. */
export function automaticReply(message: string, firstName: string): { about: string; text: string } | null {
  const text = message.trim();
  const end = '\n\nThis is an automatic answer. A person at Rillcod will also read your message. Reply STOP to stop messages from us.';
  if (needsAPerson(text)) return { about: 'person', text: `Hello ${firstName}. We have your message and we are sorry about this. A person at the Rillcod office will read it and answer you. If it cannot wait, call ${brandContact.phoneShort}.\n\nReply STOP to stop messages from us.` };
  const [best] = findAnswers(text, 1);
  if (best) return { about: best.id, text: `Hello ${firstName}.\n\n${answerAsText(best)}${end}` };
  if (/^(hi|hello|hey|good (morning|afternoon|evening))\b/i.test(text) && text.split(/\s+/).length <= 5) return { about: 'greeting', text: `Hello ${firstName}. How can we help? You can ask about results, payments, signing in or registering a child.${end}` };
  return null;
}
