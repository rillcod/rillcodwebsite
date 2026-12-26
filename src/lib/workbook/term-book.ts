/**
 * The activity book for one class and one term, made from the class's own scheme of work.
 * One book is always one course. The teacher or the office can also choose another term of that
 * course, or the whole session up to the certificate.
 *
 * It uses the same sheets and the same two-ink rule as the year book in `workbook-html.ts`.
 * The year book is planned from a level's yearly focus; this one has a page for each topic
 * the class will really be taught, so the page a learner opens is this week's lesson.
 *
 * A lesson is the same work as the home practice sheet and the teacher's lesson guide, with the
 * class task on it. From Basic 4 it is two pages: one to learn it, one to make it and test it. Test
 * weeks have real questions from the lessons before them. The teacher's copy is the same book with
 * the answers in.
 */
import QRCode from 'qrcode';
import { brandContact } from '@/config/brand';
import { partLabel } from '@/lib/academic/course-part';
import { WEEK_KIND_LABELS, type SchemeWeek, type TermScheme } from '@/lib/academic/term-scheme';
import { stepsInWeeks, TEAM_KINDS, teamKindFor, type TeamStep } from '@/lib/teams/teams';
import { PRINT_COST } from './plan';
import type { SessionTerm } from './session-terms';
import { mixed, pickOne, svg, type Activity } from './activities';
import { codeLines, lineMeaning } from './guided';
import { lessonEnd, nextActivity, termProject } from './lesson-guide';
import { ANY_WORK, PUT_RIGHT } from './put-right';
import { classLevel, lessonLevels } from '@/lib/practice/steps';
import { FACES, goalOf, levelOne, levelTwo, part, reasonOf, remember, rememberLine, says, SHEET_STYLES, testQuestions } from './practice-sheet';
import { colourPage, COVER_WEB, coverTop, doneBox, esc, monoPage, ruledLines, STYLES } from './workbook-html';

type BookWeek = Pick<SchemeWeek, 'topic' | 'kind' | 'points' | 'goals' | 'task' | 'page'> & { label: string; key: string };

/** What the teacher or the office chose. Left out, it is this term's book as the scheme has it. */
export type BookChoice = {
  /** Every term of this one course for the session, and which of them go in the book. */
  session?: readonly SessionTerm[]; number?: number | null; terms?: readonly number[];
  /** Lessons left out, as `term:week`. */
  skip?: readonly string[];
  pages?: 'auto' | 'one' | 'two';
  /** The home practice for each lesson, by the lesson's key, for the square a phone can scan. */
  scan?: Readonly<Record<string, string>>;
  /** The same book with the answers in. */
  teacher?: boolean;
  /** How it is printed. On both sides, unless the printer can only do one. */
  sides?: 'both' | 'one';
};
type BookTerm = { number: number | null; label: string; weeks: BookWeek[] };

/** Topics moved to next term are left out; topics brought in from last term come first. */
export function bookWeeks(scheme: TermScheme): BookWeek[] {
  return [
    ...(scheme.carriedIn ?? []).filter((item) => !item.taught).map((item) => ({
      topic: item.topic, kind: 'lesson' as const, points: [], goals: [], page: item.page, label: 'From last term', key: `from:${item.planId}:${item.week}`,
    })),
    ...scheme.weeks.filter((week) => !week.carried).map((week) => ({ ...week, label: `Week ${week.week}`, key: `now:${week.week}` })),
  ];
}

/** The part this class is on. A holiday programme has no parts, so it keeps its own name. */
const here = (scheme: TermScheme) => (scheme.part ? partLabel(scheme.part) : scheme.termLabel);

/** The parts in this book. The class's own scheme is always used for the term it is in. */
export function bookTerms(scheme: TermScheme, choice: BookChoice = {}): BookTerm[] {
  const now = choice.number ?? null;
  const wanted = choice.terms?.length ? [...choice.terms].sort() : [now];
  const keep = (weeks: BookWeek[]) => weeks.filter((week) => !choice.skip?.includes(week.key));
  return wanted.flatMap((number) => {
    if (number === now) return [{ number, label: choice.session?.find((term) => term.number === now)?.label ?? here(scheme), weeks: keep(bookWeeks(scheme)) }];
    const term = choice.session?.find((item) => item.number === number);
    return term?.weeks.length ? [{ number, label: term.label, weeks: keep(term.weeks.filter((week) => !week.carried).map((week) => ({ ...week, label: `Week ${week.week}`, key: `${number}:${week.week}` }))) }] : [];
  }).filter((term) => term.weeks.length > 0);
}
const withRoad = (choice: BookChoice) => !!choice.session?.length;
const isLast = (terms: BookTerm[]) => terms.some((term) => term.number === 3);

const isProject = (week: BookWeek) => week.kind === 'project' || (week.kind === 'exam' && /\bproject\b/i.test(week.topic));
const twoPages = (scheme: TermScheme, week: BookWeek, pages: BookChoice['pages'] = 'auto') => week.kind === 'lesson'
  && (pages === 'two' || (pages === 'auto' && ['middle', 'older'].includes(classLevel(scheme.className).level)));

const pagesIn = (html: string) => html.match(/<section class="page /g)?.length ?? 0;
/** Pages, sheets of paper, and what one copy costs in ink and paper. Binding is extra: it has not been quoted. */
export function bookCost(html: string, sides: BookChoice['sides'] = 'both'): { pages: number; sheets: number; perCopy: number } {
  const pages = pagesIn(html);
  return { pages, sheets: sides === 'one' ? pages : Math.ceil(pages / 2), perCopy: pages * PRINT_COST.mono };
}

const bullets = (items: string[], most: number) =>
  `<ul class="tb-list">${items.slice(0, most).map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`;

const write = (label: string, answer = '') => `<div class="ac-line"><b>${label}</b>${answer ? `<span class="gd-key">${esc(answer)}</span>` : '<i class="ac-fill"></i>'}</div>`;
const pick = (items: readonly string[]) => `<p class="tb-picks">${items.map((item) => `<b class="gd-pick">${esc(item)}</b>`).join(' ')}</p>`;

const DONE = `<div class="done"><span class="done-box"></span><span class="done-label">Level 1 done</span><span class="done-box"></span><span class="done-label">Level 2 done</span><span class="done-sign">Teacher</span></div>`;

const STAR = svg(24, 24, '<path d="M12 2l3 6.6 7 .8-5.2 4.8 1.4 7L12 17.7 5.8 21.2l1.4-7L2 9.4l7-.8z"/>', 'tb-star');
/** Five stars to colour in. */
const STARS = `<span class="tb-stars">${STAR.repeat(5)}</span>`;

/** A square that opens this lesson's practice on a phone. The score goes to the teacher. */
function scanSquare(path: string | undefined): string {
  if (!path) return '';
  const { modules } = QRCode.create(`${brandContact.siteUrl}${path}`, { errorCorrectionLevel: 'L' });
  const { size, data } = modules;
  let dots = '';
  for (let row = 0; row < size; row++) for (let at = 0; at < size; at++) if (data[row * size + at]) dots += `M${at + 2} ${row + 2}h1v1h-1z`;
  return `<svg class="tb-scan" viewBox="0 0 ${size + 4} ${size + 4}" role="img" aria-label="Scan to practise" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#ffffff"/><path fill="#000000" d="${dots}"/></svg>`;
}

/** Two minutes with the person beside them, so every lesson has something to do together. */
const TOGETHER = [
  'Swap books. Write one thing they did well',
  'Ask them question 2 from Level 1. Write their answer',
  'Ask them what your work is for. Write what they say',
  'Find one spelling mistake in each other’s work. Write it correctly',
  'Ask them what you should add. Write it',
  'Tell them where people could use this. Write the place',
  'Write one question about today for them to answer',
  'Each say today’s lesson in one sentence. Write the better one',
  'Show them your hardest part. Write what they would do',
  'Ask them to use your work. Write the first thing they did',
];
const together = (index: number) => `<div class="ac-line tb-pair"><b>With a partner</b><span>${TOGETHER[index % TOGETHER.length]}</span><i class="ac-fill"></i></div>`;

/** Read the example line by line. A lesson that is not code has one poor piece of work to put right. */
function understand(activity: Activity, key: boolean): string {
  const { guide } = activity;
  if (guide) {
    // A second lesson on the topic reads its own lines, still mixed up, so the page beside it is not given away.
    const second = activity.title === guide.next?.title ? guide.next : null;
    const lines = (second ? mixed(second.lines).map((at) => second.lines[at].trim()) : codeLines(guide.code)).filter((line) => !/^[\s})\];,]+$/.test(line)).slice(0, 7);
    return part('What does each line do?', `<p>Read each line. Say it to a partner, then write it in your own words.</p>
      <table class="tb-lines"><tbody>${lines.map((line, at) => `<tr><td><pre>${esc(line)}</pre></td><td>${key || at === 0 ? `<span class="gd-key">${esc(lineMeaning(line))}</span>` : ''}</td></tr>`).join('')}</tbody></table>
      ${write('The hardest line for me is')}`, 'ps-main');
  }
  const { story, bad, fix } = activity.wrong ?? PUT_RIGHT[activity.title] ?? ANY_WORK;
  return part('Put this right', `<p>${esc(story)}</p><p class="tb-bad">${esc(bad)}</p><p><b>Write it better. Fill in these three lines.</b></p>${fix.map(([ask, answer], at) => `<div class="tb-point"><p><b>${at + 1}.</b> ${esc(ask)}</p>${key ? `<span class="gd-key">${esc(answer)}</span>` : '<i class="tb-long"></i>'}</div>`).join('')}`, 'ps-main');
}

/** Lines that take whatever room is left on the page, and none when there is none. */
const ROOM = `<div class="tb-room"><b>My own version, from the first line to the last</b><i></i></div>`;

/** Real things to try, what should happen, and room for what did. */
function testTable(activity: Activity): string {
  const second = activity.guide && activity.title === activity.guide.next?.title;
  const rows = activity.tests ?? (!activity.guide ? [['Show it to someone who was not here. Ask: “What is this about?”', 'They tell you the right thing'], ['Ask them: “What did you not understand?”', 'They say “nothing”'], ['Read every word aloud', 'No spelling mistake']]
    : second ? [['Run it', 'It shows the same as step 1'], ['Move one line to the wrong place', 'It shows something else. Put it back'], ['Run your own version', 'It shows your own words']] : activity.guide.tests);
  return part(activity.guide || activity.tests ? 'Test it' : 'Try it on a real person', `<table class="tb-test"><thead><tr><th>Try this</th><th>It should do this</th><th>Did it? Circle one</th></tr></thead><tbody>${rows.map(([tried, should]) => `<tr><td>${esc(tried)}</td><td>${esc(should)}</td><td>${pickOne(['yes', 'no, I will fix it'])}</td></tr>`).join('')}</tbody></table>${write(activity.guide ? 'If you circled no, write the line you changed' : 'If you circled no, write what you changed')}`);
}

/** One page for young classes, two from Basic 4. The class task says what each level does. */
function lessonPages(scheme: TermScheme, week: BookWeek, index: number, eyebrow: string, foot: string, choice: BookChoice, used: Activity[]): string {
  const { pages, teacher: key = false } = choice;
  const square = scanSquare(choice.scan?.[week.key]);
  const activity = nextActivity(week, scheme, used);
  const goal = says(goalOf({ ...activity, end: lessonEnd(week, activity) }), `<div class="ps-why">${reasonOf(activity)}</div>`, square);
  const levels = lessonLevels(week.task, scheme.className, scheme.courseTitle);
  const written = /\blevel\s*2\b/i.test(week.task ?? '');
  const task = written ? `<p><b>Class task.</b> Level 1: ${esc(levels.one)} Level 2: ${esc(levels.two)}</p>` : week.task ? `<p><b>Class task:</b> ${esc(week.task)}</p>` : '';
  // Different numbers from the home sheet, so nobody can copy one from the other.
  const seed = (index + 1) * 104729;
  if (!twoPages(scheme, week, pages)) return monoPage(week.topic, eyebrow, `${goal}${rememberLine(week)}${levelOne(week, scheme, seed, 1, key)}${levelTwo(activity, key)}${task}${written ? '' : together(index)}${DONE}`, foot, true);
  return `${monoPage(week.topic, `${eyebrow} · Learn it`, `${goal}${remember(week, 'What I learned')}${levelOne(week, scheme, seed, 1, key)}${understand(activity, key)}
    ${together(index)}
    <div class="ps-end"><div><b>How did it go? Colour one.</b><div>${FACES}</div></div><div><b>I still want to ask</b><i></i></div></div>`, foot, true)}
  ${monoPage(week.topic, `${eyebrow} · Make it`, `${(activity.guide ? levelTwo(activity, key).replace(/<\/div>$/, `${ROOM}</div>`) : levelTwo(activity, key))}${task}${testTable(activity)}
    <div class="ac-line"><b>I showed it to</b><i class="ac-fill"></i><b>They said</b><i class="ac-fill" style="flex:2"></i></div>${DONE}`, foot)}`;
}

type Made = { week: BookWeek; activity: Activity };

/** A long lesson name would push the last lines off the sheet, so it is cut at its first comma or colon. */
const shortName = (week: BookWeek) => week.topic.length <= 34 ? week.topic : `${week.label}: ${week.topic.split(/[:,]/)[0].trim()}`;

/** Nine questions and one thing to show, marked out of 20, all from lessons already taught. */
function testPage(scheme: TermScheme, week: BookWeek, made: Made[], index: number, eyebrow: string, foot: string, key: boolean): string {
  const show = [...made].reverse().find((item) => item.activity.guide)?.activity ?? made[made.length - 1].activity;
  const { guide } = show;
  const change = guide ? guide.change[0] : 'Your teacher will choose one thing for you to change.';
  const marks: Array<[string, number]> = guide ? [['It starts and works', 3], ['I made the change by myself', 3], ['I can say what each part does', 3], ['I can say one thing I would add', 2]]
    : [['I can show the finished work', 3], ['I made the change by myself', 3], ['I can say why I made it this way', 3], ['I can say what to do better', 2]];
  return monoPage(week.topic, eyebrow, `<div class="ps-name"><span>Name</span><i></i><span>Date</span><i></i><span class="tb-score">Score&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;/ 20</span></div>
    ${part('Section A: circle the right answer (1 mark each, 9 marks)', testQuestions(made.map((item) => item.week), scheme, (index + 1) * 15485863, key))}
    ${part('Section B: show your teacher (11 marks)', `<p>Open your work from “${esc(show.title)}”. ${esc(change)}</p>
      <table class="tb-marks"><tbody>${marks.map(([item, marks]) => `<td>${item} <b>(${marks}&nbsp;marks)</b></td><td><span class="done-box"></span></td>`).reduce((rows, cell, n) => rows + (n % 2 ? `${cell}</tr>` : `<tr>${cell}`), '')}</tbody></table>${key && show.guide ? `<p class="gd-key">What you should see: ${esc(show.guide.change[1])}</p>` : ''}`)}
    ${part('What I will practise next', `<p>Circle the lessons you want to do again with a partner.</p>${pick([...new Set(made.slice(-6).map((item) => shortName(item.week)))])}<p>I will practise on: ${pickOne(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'])}</p>`, 'ps-main')}`, foot, true);
}

/** The term project, built from the pieces the lessons made. */
function projectPage(week: BookWeek, made: Made[], eyebrow: string, foot: string): string {
  const task = week.task || (week.goals.length ? week.goals.slice(0, 2).join('. ') : week.points.length ? `You will need: ${week.points.slice(0, 3).join('; ')}.` : '');
  return monoPage(week.topic, eyebrow, `${task ? says(esc(task)) : ''}
    ${part('1. Who is it for?', `${pick(['my family', 'younger children', 'my school', 'a shop', 'my friends'])}<p class="ac-see"><b>Example:</b> Mama Tee forgets who owes her money. Our app helps her by keeping the list.</p>${write('Their problem is')}${write('It helps them by')}`)}
    ${part('2. Which pieces will you use?', `<p>You already made these. Circle at least three, then open them and use them again.</p>${pick([...new Set(made.map((item) => item.activity.title))].slice(-10))}`)}
    ${part('3. Draw it, then build one part at a time', `<p class="ac-see"><b>Example:</b> First I build a box to type a name. It works when I type Ada and see Ada.</p><div class="tb-build"><div class="ac-box"><b>What people will see</b></div><div>${['First I build', 'It works when', 'Then I build', 'It works when', 'Last I build', 'It works when'].map((label) => write(label)).join('')}</div></div>`, 'ps-main')}
    ${part('4. Test it with a real person', `<table class="tb-test"><thead><tr><th style="width:42%">Try this</th><th style="width:26%">It should do this</th><th>Did it? Circle one</th></tr></thead><tbody><tr><td>Give it to someone. Do not help them.</td><td>They know what to do</td><td>${pickOne(['yes', 'no, I will fix it'])}</td></tr><tr><td>Let them press or type the wrong thing</td><td>It does not stop working</td><td>${pickOne(['yes', 'no, I will fix it'])}</td></tr></tbody></table>${write('What I fixed after that')}`)}${doneBox()}`, foot, true);
}

function weekPage(scheme: TermScheme, week: BookWeek, steps: TeamStep[], index: number, foot: string, choice: BookChoice, used: Activity[], made: Made[], since: Made[]): string {
  const eyebrow = [week.label, week.kind === 'lesson' ? '' : WEEK_KIND_LABELS[week.kind], steps.length ? `Team: ${steps.map((step) => step.label).join(', ')}` : ''].filter(Boolean).join(' · ');
  if (week.kind === 'lesson') return lessonPages(scheme, week, index, eyebrow, foot, choice, used);
  // Many terms end with a project in the examination week.
  if (isProject(week)) return projectPage(week, made, eyebrow, foot);
  const taught = week.kind === 'exam' || !since.length ? made : since;
  if (taught.length) return testPage(scheme, week, taught, index, eyebrow, foot, !!choice.teacher);
  return monoPage(week.topic, eyebrow, `${week.points.length ? `<div class="m-panel"><b>Get ready for these</b>${bullets(week.points, 6)}</div>` : ''}<div class="m-panel"><b>My questions for the teacher</b>${ruledLines(4)}</div>${doneBox()}`, foot, true);
}

/** The first page of the teacher's copy. The lesson guide on the Scheme of Work follows the same steps. */
const teachPage = (scheme: TermScheme) => monoPage('How to teach from this book', 'Teacher’s copy', `
    <p class="m-lede">Answers are filled in or marked in black. Open the class on the Scheme of Work page for the full guide to each lesson.</p>
    <table class="tb-plan"><tbody>${[
      ['5 minutes', 'Start', 'Ask what they remember. Read out what they will have at the end.'],
      ['10 minutes', 'See it work', 'Show the example working before you explain it. Ask what each line does.'],
      ['20 minutes', 'Change it and add to it', 'Everyone does steps 2 and 3. Walk round. Give a clue, not the answer.'],
      ['15 minutes', 'Make it yours', 'They choose what it is about. Nobody copies the example.'],
      ['10 minutes', 'Test and show', 'They swap, try the tests and tell each other what to fix. Tick the books.'],
    ].map(([time, title, words]) => `<tr><td>${time}</td><td colspan="2"><b>${title}</b><br>${words}</td></tr>`).join('')}</tbody></table>
    <div class="m-panel"><b>If a learner is slow</b><p>Let them finish step 2 well. Sit them beside someone who can explain. They do not need to finish every step.</p></div>
    <div class="m-panel"><b>If a learner is fast</b><p>Ask for the class task, then one idea of their own. They can teach a friend.</p></div>
    <div class="m-panel"><b>If there are few computers</b><p>One types, one reads the book aloud. Change places at every step. With no computer, they write what they think it will show.</p></div>
    <div class="m-panel tb-goal"><b>My notes</b>${ruledLines(4)}</div>`, scheme.courseTitle);

/** The team's own page: who is in it, and which lesson each step goes with. */
function teamPage(scheme: TermScheme, weeks: BookWeek[], steps: TeamStep[][], name: string, foot: string): string {
  return monoPage('Our team project', name, `<p class="m-lede">Your teacher ticks each step when the whole team has finished it.</p>
    <div class="ac-line"><b>Our team is called</b><i class="ac-fill"></i></div>
    <div class="tm-who">${[1, 2, 3, 4, 5, 6].map((n) => `<div class="ac-line"><b>${n}</b><i class="ac-fill"></i></div>`).join('')}</div>
    <p><b>We take turns to be:</b> ${esc(TEAM_KINDS[teamKindFor(scheme.courseTitle)].roles.join(', '))}.</p>
    <table class="tb-plan tm-steps"><tbody>${weeks.flatMap((week, i) => steps[i].map((step) => `<tr><td>${esc(week.label)}</td><td><b>${esc(step.label)}</b><br>${esc(step.ready)}</td><td><span class="done-box"></span></td></tr>`)).join('')}</tbody></table>
    <div class="m-panel tb-goal"><b>The part I did myself</b>${ruledLines(2)}</div>`, foot);
}

/** Show day: other people use the project, score it and say what to change. The class votes too. */
function showPage(name: string, foot: string): string {
  return monoPage('Our project show', name, `${says('Let people use your project. Watch them. Do not help at first!')}
    <table class="plog tb-show"><thead><tr><th>Who used it</th><th>Colour the stars</th><th>They liked</th><th>They would change</th></tr></thead><tbody>${`<tr><td></td><td>${STARS}</td><td></td><td></td></tr>`.repeat(5)}</tbody></table>
    <div class="ac-line"><b>We got</b><i class="ac-fill" style="flex:.3"></i><b>stars out of 25. The most stars came from</b><i class="ac-fill"></i></div>
    ${part('Vote for other teams', `<p>You cannot vote for your own team.</p><div class="ac-line"><b>Helps people the most</b><i class="ac-fill"></i></div><div class="ac-line"><b>Explained it best</b><i class="ac-fill"></i></div><div class="ac-line"><b>Surprised me the most</b><i class="ac-fill"></i></div>`)}
    <div class="m-panel tb-goal"><b>What we will change because of what people said</b>${ruledLines(3)}</div>`, foot);
}

/** These two are only used where a page is needed, so that the next lesson opens on two facing pages. */
const wordsPage = (name: string, foot: string) => monoPage('My coding words', name, `<p class="m-lede">Write each new word when you meet it. Say what it means in your own words, or draw it.</p>
    <table class="plog tb-words"><thead><tr><th>The word</th><th>What it means</th><th>Where I used it</th></tr></thead><tbody><tr><td>Bug</td><td>A mistake in the instructions</td><td>My first program</td></tr>${'<tr><td></td><td></td><td></td></tr>'.repeat(9)}</tbody></table>`, foot);
const againPage = (name: string, foot: string) => monoPage('Put my mistakes right', name, `<p class="m-lede">Look at the page before this one. Do each question you missed again.</p>
    <table class="plog tb-words"><thead><tr><th>Question</th><th>The right answer</th><th>Why it is right</th></tr></thead><tbody>${'<tr><td></td><td></td><td></td></tr>'.repeat(6)}</tbody></table>
    <div class="m-panel tb-goal"><b>What I will remember next time</b>${ruledLines(3)}</div>`, foot);

/** The whole course on one page: three parts, one certificate. This book's parts are marked. */
function roadPage(scheme: TermScheme, session: readonly SessionTerm[], terms: BookTerm[]): string {
  const legs = session.map((term) => {
    const inBook = terms.some((item) => item.number === term.number);
    const topics = term.weeks.filter((week) => week.kind === 'lesson' && !week.carried).map((week) => week.topic);
    return `<div class="rd-leg"><span class="rd-n">${term.number}</span><div class="rd-body"><h3>${term.label}${inBook ? '<em>In this book</em>' : ''}</h3>
      ${topics.length ? `<ul>${topics.slice(0, 12).map((topic) => `<li>${esc(topic.length > 62 ? `${topic.slice(0, 60).trimEnd()}…` : topic)}</li>`).join('')}</ul>` : '<p>Your teacher will tell you these topics.</p>'}
      <div class="ac-line"><b>My project</b><i class="ac-fill"></i></div>
      <div class="rd-sign"><span class="done-box"></span><b>Project shown</b><b>Teacher</b><i class="ac-fill"></i><b>Date</b><i class="ac-fill"></i></div></div></div>`;
  }).join('');
  return monoPage('My road to the certificate', scheme.courseTitle, `${says('One course, three parts. Finish each part, show your project and get it signed.')}
    <div class="rd">${legs}<div class="rd-leg rd-end"><span class="rd-n">★</span><div class="rd-body"><h3>${esc(scheme.courseTitle)} certificate</h3><p>After all three parts are signed, the academy checks my results and my projects.</p></div></div></div>`, scheme.courseTitle);
}

/** Only in a book that reaches the last part. It helps the check; it is not the certificate. */
const readyPage = (scheme: TermScheme, session: readonly SessionTerm[]) => monoPage('Am I ready for my certificate?', scheme.courseTitle, `
    <p class="m-lede">Fill this in with your teacher at the end of ${session[session.length - 1].label}.</p>
    <table class="tb-plan"><tbody>${[...session.map((term) => `My ${term.label} project works and I can explain it`), 'I can read, find, write with help and write alone', 'My reports for all three parts are ready'].map((item) => `<tr><td colspan="2">${item}</td><td><span class="done-box"></span></td></tr>`).join('')}</tbody></table>
    <table class="plog"><thead><tr><th>My three best projects</th><th>What it does</th><th>Who has used it</th></tr></thead><tbody>${'<tr><td></td><td></td><td></td></tr>'.repeat(3)}</tbody></table>
    <div class="m-panel tb-goal"><b>What I can do now that I could not do when I started</b>${ruledLines(4)}</div>
    <div class="m-panel"><b>For the teacher</b><div class="ac-line"><span>Name and signature</span><i class="ac-fill"></i><span>Date</span><i class="ac-fill" style="flex:.4"></i></div></div>`, scheme.courseTitle);

export function buildTermBookHTML(scheme: TermScheme, choice: BookChoice = {}): string {
  const terms = bookTerms(scheme, choice);
  const span = terms.length > 1 ? `${terms[0].label} to ${terms[terms.length - 1].label}` : terms[0] && terms[0].number !== (choice.number ?? null) ? terms[0].label : here(scheme);
  const cover = colourPage(`<div class="cov">
      ${coverTop(span)}
      <div class="cov-mid tb-mid">
        <h1 class="cov-title">${esc(scheme.courseTitle)}</h1>
        <p class="cov-sub">${choice.teacher ? 'Teacher’s copy, with answers' : 'My activity book'}</p>
        <div class="cov-art">Draw what you want to make</div>
      </div>
      <div class="cov-name">
        <label>This book belongs to</label><div class="cov-rule"></div>
        <label>My class</label><div class="cov-rule"></div>
        <label>My school</label><div class="cov-rule"><span class="cov-filled">${esc(scheme.schoolName)}</span></div>
      </div>
      ${COVER_WEB}
    </div>`);
  const used: Activity[] = [];
  let lesson = 0;
  // Printed on both sides, a lesson's two pages must lie open side by side, so it starts on a left page.
  let count = pagesIn(cover) + (choice.teacher ? 1 : 0) + (withRoad(choice) ? 1 : 0);
  const inside = terms.map((term) => {
    const name = terms.length === 1 ? span : term.label;
    const foot = `${scheme.courseTitle} · ${name}${choice.teacher ? ' · Teacher’s copy' : ''}`;
    const project = termProject(term.weeks);
    const plan = monoPage('What I will learn', name, `
      <p class="m-lede">Every lesson has its own page. Tick it when the work is done.${term.weeks.some((week) => choice.scan?.[week.key]) ? ' Scan the square on a lesson page with a phone to practise. Your teacher sees your score.' : ''}</p>
      <table class="tb-plan"><tbody>${term.weeks.map((week) => `<tr><td>${esc(week.label)}</td><td>${esc(week.topic)}</td><td><span class="done-box"></span></td></tr>`).join('')}</tbody></table>
      ${part('How much can I do?', `<p>Colour the stars today. Come back in the last week and colour the second row.</p><div class="tb-know"><b>First week</b>${STARS}<b>Last week</b>${STARS}</div>`)}
      ${part('Where this book is going', `<p>${project ? `We finish with: <b>${esc(project)}</b>. ` : ''}Each lesson gives you one piece for it. Who should it help? Circle one.</p>${pick(['my family', 'younger children', 'my school', 'a shop', 'my friends'])}${write('I want it to')}`)}`, foot);
    const steps = stepsInWeeks(teamKindFor(scheme.courseTitle), term.weeks);
    const made: Made[] = [];
    let since: Made[] = [];
    const pagesOf = term.weeks.map((week, i) => {
      const before = used.length;
      const page = weekPage(scheme, week, steps[i], lesson++, foot, choice, used, made, since);
      if (week.kind === 'lesson') { const item = { week, activity: used[before] }; made.push(item); since.push(item); } else since = [];
      return page;
    });
    const end = monoPage('What I made', 'Show this page at home', `
      <table class="tb-made"><thead><tr><th>I made</th><th>It works</th><th>In our project</th><th>Who I showed</th></tr></thead>
      <tbody>${made.slice(0, 12).map((item) => `<tr><td>${esc(item.activity.title)}</td><td><span class="done-box"></span></td><td><span class="done-box"></span></td><td></td></tr>`).join('')}</tbody></table>
      <div class="m-panel tb-goal"><b>I am most proud of</b>${ruledLines(3)}</div>
      <div class="m-panel tb-goal"><b>A word from my parent</b>${ruledLines(3)}</div>`, foot);
    const pages: string[] = [];
    [plan, teamPage(scheme, term.weeks, steps, name, foot), ...pagesOf, showPage(name, foot), end].forEach((page, i) => {
      if (choice.sides !== 'one' && pagesIn(page) === 2 && count % 2 === 0) { pages.push(term.weeks[i - 3] && term.weeks[i - 3].kind !== 'lesson' ? againPage(name, foot) : wordsPage(name, foot)); count += 1; }
      pages.push(page); count += pagesIn(page);
    });
    return pages.join('\n');
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(scheme.courseTitle)} activity book, ${esc(span)}</title>
<style>${STYLES}${SHEET_STYLES}
  /* Room for staples or a spiral: on the left of a right-hand page and on the right of a left-hand page. */
  .page-mono { padding-left: 14mm; padding-right: 6mm; }${choice.sides === 'one' ? '' : ' .page-mono:nth-of-type(even) { padding-left: 6mm; padding-right: 14mm; }'}
  .tb-words { flex: 1; } .tb-words th { width: 28%; } .tb-words th:nth-child(2) { width: 42%; }
  .tb-mid { padding: 3mm 0 7mm; } body { counter-reset: sheet; } .page { counter-increment: sheet; } .m-foot > span::after { content: " · page " counter(sheet); }
  .tb-star { width: 6mm; height: 6mm; } .tb-stars { display: inline-flex; gap: 1mm; } .tb-know { display: flex; align-items: center; justify-content: space-between; gap: 3mm; margin-top: 2mm; font-size: 11.5pt; } .tb-know .tb-star { width: 8mm; height: 8mm; }
  .tb-scan { width: 18mm; height: 18mm; flex: none; margin: -1mm 0; } .page-mono { padding-bottom: 7.5mm; } .m-body { gap: 2.2mm; } .m-foot { padding-top: 2mm; } .m-head { margin-bottom: 2.4mm; } .done { padding-top: 2mm; } .done-box { width: 7mm; height: 7mm; } .tb-pair { min-height: 6mm; }
  .tb-pair span { font-size: 11pt; } .tb-pair .ac-fill { min-width: 40mm; } .m-body .plog.tb-show td { height: 14mm; } .tb-show td:nth-child(2) { width: 42mm; } .tb-show th { width: 22%; }
  .tb-lines { width: 100%; border-collapse: collapse; flex: 1; } .tb-lines td { border-bottom: 1px solid #777777; padding: .8mm 1mm; height: 8.4mm; font-size: 11pt; width: 50%; } .tb-lines pre { margin: 0; font-family: Consolas, 'Courier New', monospace; font-size: 10pt; white-space: pre-wrap; }
  .tb-room { flex: 1 1 0; min-height: 0; overflow: hidden; display: flex; flex-direction: column; font-size: 11.5pt; } .tb-room i { flex: 1; background: repeating-linear-gradient(#ffffff00 0 7.6mm, #777777 7.6mm 7.9mm); } .ps-main:has(> .tb-room) > .gd { flex: none; } .ps-main:has(> .tb-room) .ac-two { flex: none; }
  .page:has(.tb-marks) .m-body { gap: 1.8mm; } .page:has(.tb-marks) .ps-climb { gap: 2.4mm 0; } .page:has(.tb-marks) .ps-q { gap: 1mm; } .page:has(.tb-marks) .ps-q pre { font-size: 9.5pt; line-height: 1.2; } .page:has(.tb-marks) .ps-q > div { gap: 1mm; }
  .tb-bad { align-self: flex-start; border: 2px solid #000000; border-radius: 4mm 4mm 4mm 0; padding: 1.6mm 4mm; background: #eeeeee; font-weight: 700; } .tb-long { flex: 1; min-height: 7mm; max-height: 14mm; border-bottom: 1.5px solid #000000; }
  .tb-point { flex: 1; display: flex; flex-direction: column; font-size: 11.5pt; } .tb-picks { line-height: 1.9 !important; } .tb-score { border: 2px solid #000000; border-radius: 3mm; padding: 1mm 4mm; white-space: nowrap; } .tb-marks, .tb-made { width: 100%; border-collapse: collapse; font-size: 11.5pt; } .tb-marks td, .tb-made td, .tb-made th { border-bottom: 1px solid #777777; padding: 1mm 2mm; text-align: left; } .tb-marks td { padding: .5mm 2mm; } .tb-marks td:nth-child(odd) { width: 50%; } .tb-marks td:nth-child(even) { padding: .5mm 0; } .tb-made th:not(:first-child) { width: 27mm; } .tb-made th:last-child { width: 46mm; } .tb-marks .done-box, .tb-made .done-box { display: block; width: 6mm; height: 6mm; }
  .tb-build { flex: 1; display: grid; grid-template-columns: 1fr 1.2fr; gap: 5mm; } .tb-build > div:last-child { display: flex; flex-direction: column; justify-content: space-between; }
 
  .tb-test { width: 100%; border-collapse: collapse; font-size: 11pt; } .tb-test th, .tb-test td { border: 1.5px solid #000000; padding: 1mm 2mm; text-align: left; width: 33%; } .tb-test td { height: 9.5mm; }
  .rd { flex: 1; display: flex; flex-direction: column; justify-content: space-between; gap: 3mm; } .rd-leg { flex: 1; display: flex; gap: 5mm; position: relative; } .rd-leg:not(.rd-end)::before { content: ""; position: absolute; left: 6.5mm; top: 14mm; bottom: -5mm; border-left: 3px dashed #000000; }
  .rd-n { width: 14mm; height: 14mm; flex: none; border-radius: 50%; background: #000000; color: #ffffff; font-size: 17pt; font-weight: 800; line-height: 14mm; text-align: center; position: relative; } .rd-body { flex: 1; border: 2px solid #000000; border-radius: 4mm; padding: 2.5mm 4mm; display: flex; flex-direction: column; gap: 1.5mm; } .rd-body h3 { margin: 0; font-size: 13.5pt; } .rd-body em { float: right; font-style: normal; font-size: 10pt; border: 1.5px solid #000000; border-radius: 3mm; padding: .5mm 3mm; }
  .rd-body ul { flex: 1; margin: 0; padding: 0 0 0 5mm; columns: 2; column-gap: 7mm; font-size: 10.5pt; line-height: 1.3; } .rd-body li { break-inside: avoid; margin-bottom: 1mm; } .rd-sign { display: flex; align-items: flex-end; gap: 3mm; font-size: 10.5pt; } .rd-sign .done-box { width: 6mm; height: 6mm; } .rd-end { flex: none; } .rd-end .rd-body { background: #eeeeee; }
  .tb-list { margin: 0; padding-left: 6mm; font-size: 12pt; line-height: 1.45; color: #222222; }
  .tb-plan { width: 100%; border-collapse: collapse; font-size: 11.5pt; }
  .tb-plan td { border-bottom: 1px solid #999999; padding: 2mm 2mm; vertical-align: middle; }
  .tb-plan td:first-child { width: 34mm; font-weight: 700; }
  .tb-plan td:last-child { width: 12mm; }
  .tb-plan .done-box { display: block; }
  .tm-steps td { padding: 1mm 2mm; line-height: 1.3; }
  .tm-who { display: grid; grid-template-columns: 1fr 1fr; gap: 2mm 8mm; }
  .tb-goal { flex: 1; display: flex; flex-direction: column; min-height: 30mm; }
  .m-panel .lines { min-height: 34mm; }
</style></head><body>
${cover}
${choice.teacher ? teachPage(scheme) : ''}
${withRoad(choice) ? roadPage(scheme, choice.session!, terms) : ''}
${inside}
${withRoad(choice) && isLast(terms) ? readyPage(scheme, choice.session!) : ''}
</body></html>`;
}
