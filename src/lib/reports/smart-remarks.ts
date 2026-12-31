/**
 * What a class teacher would tell a parent about this result.
 *
 * Everything here comes from marks that were really recorded, the topics the
 * class was really taught, and the course. Nothing is guessed: with no homework
 * mark, homework is never mentioned. Numbers stay on the card, not in the words.
 */
import { REPORT_COMMENT_LIMIT } from './builder-suggestions';

export interface SmartRemarksInput {
  studentName?: string | null;
  gender?: string | null;
  courseName?: string | null;
  currentModule?: string | null;
  nextModule?: string | null;
  /** Topics the class was taught this term, in order. */
  taughtTopics?: string[];
  overallScore: number;
  /** Percentages. Left out or null means not recorded, which is never the same as zero. */
  tests?: number | null;
  exam?: number | null;
  classwork?: number | null;
  practical?: number | null;
  homework?: number | null;
  attendance?: number | null;
  /** The total on this learner's last report for the same course. */
  lastTotal?: number | null;
  /** Another way of saying the same thing. */
  variant?: number;
}

export interface SmartRemarksOutput {
  keyStrengths: string;
  areasForGrowth: string;
}

export type RemarkBand = 'top' | 'strong' | 'steady' | 'pass' | 'support';

/** Scores in the same band get the same kind of remark. */
export function remarkBand(score: number): RemarkBand {
  if (score >= 85) return 'top';
  if (score >= 70) return 'strong';
  if (score >= 55) return 'steady';
  if (score >= 40) return 'pass';
  return 'support';
}

/** A short mark of a pair of comments, to tell later whether anyone has changed them. */
export function wordsMark(strengths: unknown, growth: unknown): string {
  let hash = 0;
  for (const letter of `${String(strengths ?? '').trim()}|${String(growth ?? '').trim()}`) hash = ((hash << 5) - hash + letter.charCodeAt(0)) | 0;
  return (hash >>> 0).toString(36);
}

export type CommentField = 'key_strengths' | 'areas_for_growth';
/** Comments the system wrote by itself, and the level of the total it wrote them for. */
export type AutoDraft = { studentId: string } & { [field in CommentField]?: { words: string; band: RemarkBand } };

/** True when the box still holds the system's own words but the total has since moved to another level. */
export function draftNoLongerFits(draft: AutoDraft | null, studentId: string, field: CommentField, words: string, overallScore: number): boolean {
  const written = draft?.studentId === studentId ? draft[field] : undefined;
  return Boolean(written && written.words === words && written.band !== remarkBand(overallScore));
}

const clean = (value?: string | null) => String(value ?? '').replace(/^(?:module|week|lesson)\s*\d+\s*[:.–-]\s*/i, '').replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();

/** Unknown is never guessed from a name. "Your child" is what a teacher would say, and it saves repeating the name. */
function wordsFor(gender?: string | null) {
  const g = String(gender ?? '').trim().toLowerCase();
  if (/^(male|m|boy)$/.test(g)) return { he: 'he', him: 'him', his: 'his' };
  if (/^(female|f|girl)$/.test(g)) return { he: 'she', him: 'her', his: 'her' };
  return { he: 'your child', him: 'your child', his: 'your child’s' };
}

/**
 * What practice looks like in each course. Every idea works with paper or a
 * phone, because many homes have no computer.
 */
type Lens = { match: RegExp; practise: string; ask: string; stretch: string };
const LENSES: Lens[] = [
  { match: /scratch|block coding|sprite/, practise: 'plan a small Scratch story or game that uses {topic}, first on paper and then with the blocks', ask: 'Ask {him} to tell you what each block does', stretch: 'add one new idea of {his} own to a Scratch project and explain how it works' },
  { match: /prompt|language model|\bllms?\b|chatgpt|\bai\b|artificial|generative|machine learning/, practise: 'write one clear question for an AI tool, read the answer slowly and find what is wrong or missing', ask: 'Ask {him} how to tell a good AI answer from a poor one', stretch: 'use an AI tool on a real problem at school and explain what had to be corrected' },
  { match: /python|pygame|pandas|numpy/, practise: 'write one short Python program on {topic} each week, on paper if there is no computer', ask: 'Ask {him} to read a program aloud and explain it to you', stretch: 'write a small Python program that solves a real problem, such as adding up the shopping' },
  { match: /\bhtml|\bcss\b|\bweb|website|javascript|typescript|react|frontend/, practise: 'draw one web page on paper, name its parts and then build it one part at a time', ask: 'Ask {him} to open any website and name the parts of the page', stretch: 'build a small page about something {he} cares about and show it to the family' },
  { match: /robot|arduino|micro:?bit|\biot\b|sensor|circuit|electronic/, practise: 'draw the machine or circuit from class and write what each part does', ask: 'Ask {him} what each part is for and what happens if it is taken out', stretch: 'design a small machine that would help at home and explain how it would work' },
  { match: /\bapp\b|\bapps\b|prototyp|\bui\b|\bux\b|user research/, practise: 'sketch the screens of a simple app on paper and explain what each button does', ask: 'Ask {him} who the app is for and what problem it solves', stretch: 'show an app idea to three people, listen, and improve it' },
  { match: /design|\bart\b|animation|graphic|storytelling|video/, practise: 'make one picture or short story and explain why each part is there', ask: 'Ask {him} what the picture is meant to make people feel', stretch: 'finish one piece of work, ask for honest advice and improve it' },
  { match: /data|\bsql\b|dashboard|statistic/, practise: 'collect a few numbers at home, put them in a table and say what they show', ask: 'Ask {him} what the table tells you', stretch: 'answer a real question at home or school with a small table or chart' },
];
const ANY_COURSE: Lens = { match: /./, practise: 'go over one class example of {topic} again, then try a similar one without looking', ask: 'Ask {him} to teach you one thing from the lesson', stretch: 'use {topic} in a small project of {his} own and explain it to someone' };

export type TeacherPoint = {
  id: string;
  side: 'strength' | 'growth';
  /** A few words, for a button and for the line that says what the marks show. */
  label: string;
  /** The sentence for the report. */
  text: string;
  /** Read from this learner's marks, not only from the level of the total. */
  fromMarks: boolean;
};

type Told = { band: RemarkBand; fill: (text: string) => string; pick: (list: string[], salt: string) => string; points: TeacherPoint[] };

function read(input: SmartRemarksInput): Told {
  // Some registers are typed in capitals. A comment should not shout.
  const first = clean(input.studentName).split(' ')[0] || 'The learner';
  const name = first.length > 2 && first === first.toUpperCase() ? first[0] + first.slice(1).toLowerCase() : first;
  const course = clean(input.courseName);
  const topic = clean(input.currentModule) || clean(input.taughtTopics?.at(-1)) || course || 'the lessons';
  const next = clean(input.nextModule);
  const score = Math.max(0, Math.min(100, Math.round(Number(input.overallScore) || 0)));
  const band = remarkBand(score);
  const person = wordsFor(input.gender);
  const lens = LENSES.find((row) => row.match.test(course.toLowerCase())) ?? LENSES.find((row) => row.match.test(topic.toLowerCase())) ?? ANY_COURSE;
  const values: Record<string, string> = {
    name, topic, ...person, He: person.he[0].toUpperCase() + person.he.slice(1), His: person.his[0].toUpperCase() + person.his.slice(1),
    course: course || 'this course',
    next: next && !/complete/i.test(next) ? next : 'next term’s work',
  };
  const fill = (text: string) => {
    let out = text;
    for (const [key, value] of Object.entries({ practise: lens.practise, ask: lens.ask, stretch: lens.stretch, ...values })) out = out.replaceAll(`{${key}}`, value);
    return out;
  };
  const seed = `${name}|${course}|${score}`;
  const pick = (list: string[], salt: string) => {
    let hash = 0;
    for (const letter of `${seed}|${salt}`) hash = ((hash << 5) - hash + letter.charCodeAt(0)) | 0;
    return list[(Math.abs(hash) + (input.variant ?? 0)) % list.length];
  };

  const points: TeacherPoint[] = [];
  const say = (side: TeacherPoint['side'], id: string, label: string, list: string[], fromMarks = true) => points.push({ side, id, label, text: fill(pick(list, id)), fromMarks });
  const { tests = null, exam = null, homework = null, attendance = null, practical = null, classwork = null, lastTotal = null } = input;

  // A teacher does not read one mark at a time. Put side by side, the marks say how this child learns.
  const onPaper = [tests, exam].filter((mark): mark is number => mark != null);
  const papers = onPaper.length ? onPaper.reduce((a, b) => a + b, 0) / onPaper.length : null;
  const doer = practical != null && papers != null && practical >= 60 && practical - papers >= 15;
  const quietOnPaper = !doer && classwork != null && papers != null && classwork >= 65 && classwork - papers >= 15;
  const helpedAtHome = !doer && !quietOnPaper && homework != null && papers != null && homework >= 65 && homework - papers >= 20;

  // ── What went well, the most telling first ──
  if (doer) say('strength', 'doer', 'Learns best by doing', [
    'Give {him} something to build and the idea soon makes sense. That is how {he} learns best.',
    '{He} learns best with {his} hands busy, building first and explaining after.',
  ]);
  if (score < 55 && attendance != null && attendance >= 85) say('strength', 'kept-coming', 'Kept coming when it was hard', [
    '{He} still came to class week after week, even when the work was hard. We noticed that.',
    'The work was hard, but {he} did not stay away, and that gives us something to build on.',
  ]);
  if (classwork != null && homework != null && Math.min(classwork, homework) >= 75) say('strength', 'both-places', 'Works in class and at home', [
    'What {he} starts in class, {he} finishes at home, and it shows.',
    '{He} works well in class and again at home. Thank you for the part you play.',
  ]);
  if (lastTotal != null && score - lastTotal >= 5) say('strength', 'better', 'Better than last time', [
    'This is better than the last report, and we are glad to see it.',
    '{He} has moved up since the last report. Please tell {him} you noticed.',
  ]);
  if (tests != null && exam != null && exam - tests >= 10 && exam >= 50) say('strength', 'exam-up', 'Exam better than tests', [
    'The exam was better than the tests, which is a good way to end the term.',
    '{He} came back stronger in the exam after the tests.',
  ]);
  if (practical != null && practical >= 65 && practical >= score + 5) say('strength', 'practical', 'Best in practical work', [
    '{He} did especially well when it was time to build and try things.',
    'Practical work brought out the best in {him}.',
  ]);
  if (homework != null && homework >= 80 && !(classwork != null && classwork >= 75)) say('strength', 'homework', 'Homework done', [
    'Homework was done well, so please keep that habit going.',
    '{His} homework was good. Thank you for the support at home.',
  ]);
  if (classwork != null && classwork >= 75 && !(homework != null && homework >= 75)) say('strength', 'classwork', 'Good class exercises', [
    '{His} class exercises were good too.',
    '{He} worked well on the exercises in class.',
  ]);
  if (tests != null && exam != null && Math.abs(exam - tests) < 10 && Math.min(tests, exam) >= 65) say('strength', 'steady', 'Steady all term', [
    '{He} did well in both the tests and the exam.',
    '{He} was steady from the tests through to the exam.',
  ]);
  if (attendance != null && attendance >= 90) say('strength', 'present', 'Always in class', [
    '{He} came to class regularly, and that helps a lot.',
    '{He} was in class week after week. Thank you for that.',
  ]);

  // ── What needs attention, the most urgent first ──
  if (attendance != null && attendance < 75) say('growth', 'absent', 'Missed lessons', [
    '{name} missed some lessons, and each one leaves a gap. Please help {him} be in class every week.',
    'Missed lessons made this term harder for {name}. Being in class every week is the first thing to put right.',
  ]);
  if (doer) say('growth', 'write-it', 'Can build it, must write it', [
    '{name} can do the work, but putting it on paper is harder. After each practical, let {him} tell you in two sentences what was built and why.',
    'The papers were harder for {name} than the building was. Writing a few lines about each project will help {him} answer questions about it.',
  ]);
  if (quietOnPaper) say('growth', 'alone', 'Good in class, harder alone', [
    'In class {name} can do this work, but alone with a question paper it is harder. Two questions a week, tried alone before asking anyone, will help.',
    '{name} manages well in class with others around. Now we want {him} to try the first step alone before asking for help.',
  ]);
  if (helpedAtHome) say('growth', 'home-first', 'Try homework alone first', [
    'Homework is stronger than the papers. Let {him} try each question alone first, and only then look at it together.',
    '{name} does better at home than on paper. Please let {him} make a few mistakes alone before you step in. They teach a lot.',
  ]);
  if (tests != null && exam != null && tests - exam >= 12) say('growth', 'exam-down', 'Exam lower than tests', [
    '{name} knew more in the tests than the exam paper showed. Answering a few questions against the clock at home will build confidence.',
    'The exam did not show all that {name} knows. We will practise reading each question slowly and checking the answer.',
  ]);
  if (homework != null && homework < 50) say('growth', 'homework-low', 'More homework practice', [
    'Homework was the weak part this term. Ten quiet minutes at home, twice a week, would help {name}.',
    '{name} needs to give homework more time. It shows us early what is not yet clear.',
  ]);
  if (lastTotal != null && lastTotal - score >= 8) say('growth', 'lower', 'Lower than last time', [
    'This result is lower than the last one, and we know {name} can do better. Let us find out together what made this term harder.',
    '{name} has done better than this before. A quiet talk at home about what was difficult would help us both.',
  ]);
  if (practical != null && practical < 50 && practical <= score - 5) say('growth', 'practical-low', 'More hands-on practice', [
    '{name} understands the ideas better than {his} practical work shows. A good way to practise is to {practise}.',
  ]);
  if (classwork != null && classwork < 50) say('growth', 'classwork-low', 'Ask for help early', [
    'Class exercises were not easy for {name}. We want {him} to ask for help early, before the lesson moves on.',
  ]);

  // ── The next step for this level, in this course ──
  const step: Record<RemarkBand, [string, string[]]> = {
    top: ['A bigger challenge', ['{name} is ready for something bigger: to {stretch}.', 'To keep growing, {name} can {stretch}.']],
    strong: ['One harder task', ['The next step for {name} is to try harder questions alone, then check every answer.', '{name} can reach the very top by checking work slowly before handing it in. At home, {he} can {stretch}.']],
    steady: ['Practise at home', ['To feel surer of {topic}, {name} can {practise}.', 'A little practice each week will lift {name} from good to very good. {He} can {practise}.']],
    pass: ['Go over the basics', ['{name} needs more practice with the basics of {topic}. Twice a week, {he} can {practise}.', 'The basics of {topic} are not firm yet. We will go over them in class, and at home {name} can {practise}.']],
    support: ['Start with the basics', ['{name} needs our help with the basics of {topic}. We will take one small step at a time in class, and at home {he} can {practise}.', 'We will go back to the basics with {name}, slowly and without pressure. At home, {he} can {practise}.']],
  };
  say('growth', 'step', step[band][0], step[band][1], false);
  say('growth', 'ask', 'How parents can help', ['{ask}. Explaining it helps {him} remember.', '{ask}. A few minutes is enough.'], false);
  if (next && !/complete/i.test(next)) say('growth', 'next', `Ready for ${next}`.slice(0, 28), ['This will make {next} much easier.', 'It will also prepare {him} for {next}.'], false);
  return { band, fill, pick, points };
}

/** What only a teacher sees. No mark shows it, so the teacher taps it; it is never written alone. */
const SEEN: Array<[TeacherPoint['side'], string, string]> = [
  ['strength', 'Keeps trying', 'When something does not work, {name} keeps trying until it does.'],
  ['strength', 'Helps classmates', '{name} is kind and helps classmates who are stuck.'],
  ['strength', 'Asks good questions', '{name} asks good questions, and the whole class learns from them.'],
  ['strength', 'Growing in confidence', '{name} is more confident now than at the start of the term.'],
  ['growth', 'Speak up more', 'We would love to hear {his} ideas in class more often.'],
  ['growth', 'Slow down and check', '{name} works fast. Slowing down to check each step will save marks.'],
  ['growth', 'Stay with the lesson', '{name} learns much more when {he} stays with the lesson from start to finish.'],
];

/** The first sentence: what this learner now understands. */
const OPENING: Record<RemarkBand, string[]> = {
  top: [
    '{name} understands our work on {topic} very well and can be proud of this result.',
    'It has been a joy to teach {name} this term. The work on {topic} is very clear to {him}.',
    '{name} has done excellent work in {course}, and the work on {topic} is now a real strength.',
    'You should be very pleased with {name}. {topic} is not easy, and {he} handles it well.',
    '{name} could explain {topic} to a friend by now, and that is the best sign of real understanding.',
  ],
  strong: [
    '{name} has a good understanding of {topic} and worked well this term.',
    'Well done to {name}. Most of our work on {topic} is clear, and the result shows it.',
    '{name} did well in {course} this term and has a good hold on {topic}.',
    'We are happy with how {name} handled {topic} this term.',
    '{topic} made sense to {name} this term, with only a few small gaps left.',
  ],
  steady: [
    '{name} understands the main ideas in {topic} and is getting surer of them.',
    '{name} is making steady progress in {course}. The main ideas in {topic} are becoming clear.',
    'We can see {name} growing in {course}. Much of our work on {topic} is now clear.',
    '{name} has the main picture of {topic}. The finer points will come with practice.',
    '{name} is getting there with {topic}, one lesson at a time.',
  ],
  pass: [
    '{name} has made a start with {topic} and understands some of the first ideas.',
    'Some of our work on {topic} is now clear to {name}, and we can build on that.',
    '{name} found parts of {course} hard, but some first ideas in {topic} are in place.',
    '{topic} did not come easily to {name}, but the first ideas are there and we can work with them.',
    'We have seen {name} begin to make sense of {topic}, and that is where it starts.',
  ],
  support: [
    '{name} found {topic} hard this term, and we will keep helping.',
    'This was a hard term for {name} in {course}, but it does not show all that {he} can do.',
    'Our work on {topic} has not been easy for {name}. We now know where to begin helping.',
    'We want to be honest with you: {topic} is still hard for {name}. We also know it can change.',
    '{name} is still at the beginning with {topic}, and there is no shame in that.',
  ],
};
/** Said when the marks give no more to praise. Kind, and true for anyone at that level. */
const CLOSING: Record<RemarkBand, string[]> = {
  top: ['Please tell {him} how proud we are.', 'We are proud of {him}.'],
  strong: ['Please tell {him} well done from us.', 'We are pleased with this term.'],
  steady: ['We are encouraged by this term.', 'With the same effort, more will follow.'],
  pass: ['Every small step counts, and we will build on this one.', 'We will build on this together.'],
  support: ['With patience at school and at home, this can change.', 'One low result does not decide what {he} can become.'],
};

/** These already say what to do at home, so a second task is not added. */
const WHOLE_ADVICE = new Set(['practical-low', 'write-it', 'alone', 'home-first', 'homework-low', 'exam-down']);

const joined = (sentences: string[]) => sentences.reduce((all, sentence) => {
  const next = all ? `${all} ${sentence}` : sentence;
  return next.length > REPORT_COMMENT_LIMIT ? all : next;
}, '');

/** Everything worth saying about this result, for one-tap words beside the comment boxes. */
export function teacherPoints(input: SmartRemarksInput): { fromMarks: TeacherPoint[]; seen: TeacherPoint[] } {
  const { points, fill } = read({ ...input, variant: 0 });
  return { fromMarks: points, seen: SEEN.map(([side, label, text]) => ({ id: label, side, label, text: fill(text), fromMarks: false })) };
}

/** What the writer may rely on, in plain statements. It must add nothing else. */
export function teacherFacts(input: SmartRemarksInput): string[] {
  const { points } = read(input);
  const taught = (input.taughtTopics ?? []).map(clean).filter(Boolean).slice(-4);
  return [
    ...(taught.length ? [`Topics taught this term: ${taught.join(', ')}.`] : []),
    ...(clean(input.nextModule) ? [`Next topic: ${clean(input.nextModule)}.`] : []),
    ...points.filter((point) => point.fromMarks).map((point) => `${point.side === 'strength' ? 'Went well' : 'Needs attention'}: ${point.label.toLowerCase()}. A teacher might say: ${point.text}`),
    ...points.filter((point) => point.id === 'step' || point.id === 'ask').map((point) => `Advice that fits this course: ${point.text}`),
  ];
}

export function buildSmartStudentRemarks(input: SmartRemarksInput): SmartRemarksOutput {
  const { band, fill, pick, points } = read(input);
  const praise = points.filter((point) => point.side === 'strength');
  const urgent = points.filter((point) => point.side === 'growth' && point.fromMarks);
  const [step, ask, next] = ['step', 'ask', 'next'].map((id) => points.find((point) => point.id === id)?.text ?? '');
  const need = urgent[(input.variant ?? 0) % Math.min(urgent.length, 2)] ?? urgent[0];
  // What the marks say together comes first. Another wording moves on to the next thing worth saying.
  const extra = praise[praise.length ? (input.variant ?? 0) % Math.min(praise.length, 3) : 0]?.text;
  return {
    keyStrengths: joined([fill(pick(OPENING[band], 'open')), extra ?? '', fill(pick(CLOSING[band], 'close'))].filter(Boolean)),
    // One need, one step, one way to help. A parent given five things does none of them.
    areasForGrowth: joined((urgent.length ? [need.text, WHOLE_ADVICE.has(need.id) ? ask : step] : [step, (input.variant ?? 0) % 2 && next ? next : ask]).filter(Boolean)),
  };
}
