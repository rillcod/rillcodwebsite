/**
 * The activity book for one class and one term, made from the class's own scheme of work.
 * One book is always one course. The teacher or the office can also choose another term of that
 * course, or the whole session up to the certificate.
 *
 * It uses the same sheets and the same two-ink rule as the year book in `workbook-html.ts`.
 * The year book is planned from a level's yearly focus; this one has a page for each topic
 * the class will really be taught, so the page a learner opens is this week's lesson.
 *
 * A lesson is the same page as the home practice sheet, with the class task on it. From Basic 4 it
 * is two pages: one to learn it, one to make it, test it and make it better.
 */
import { brandContact } from '@/config/brand';
import { WEEK_KIND_LABELS, type SchemeWeek, type TermScheme } from '@/lib/academic/term-scheme';
import { stepsInWeeks, TEAM_KINDS, teamKindFor, type TeamStep } from '@/lib/teams/teams';
import { PRINT_COST } from './plan';
import type { SessionTerm } from './session-terms';
import { freshActivity, type Activity } from './activities';
import { classLevel, lessonLevels } from '@/lib/practice/steps';
import { FACES, lessonActivity, levelOne, levelTwo, part, remember, says, SHEET_STYLES } from './practice-sheet';
import { colourPage, doneBox, drawBox, esc, monoPage, ruledLines, STYLES, twoColumnGrid } from './workbook-html';

type BookWeek = Pick<SchemeWeek, 'topic' | 'kind' | 'points' | 'goals' | 'starts' | 'task'> & { label: string; key: string };

/** What the teacher or the office chose. Left out, it is this term's book as the scheme has it. */
export type BookChoice = {
  /** Every term of this one course for the session, and which of them go in the book. */
  session?: readonly SessionTerm[]; number?: number | null; terms?: readonly number[];
  /** Lessons left out, as `term:week`. */
  skip?: readonly string[];
  pages?: 'auto' | 'one' | 'two';
};
type BookTerm = { number: number | null; label: string; weeks: BookWeek[] };

/** Topics moved to next term are left out; topics brought in from last term come first. */
export function bookWeeks(scheme: TermScheme): BookWeek[] {
  return [
    ...(scheme.carriedIn ?? []).filter((item) => !item.taught).map((item) => ({
      topic: item.topic, kind: 'lesson' as const, points: [], goals: [], starts: '', label: `From ${item.from}`, key: `from:${item.planId}:${item.week}`,
    })),
    ...scheme.weeks.filter((week) => !week.carried).map((week) => ({ ...week, label: `Week ${week.week}`, key: `now:${week.week}` })),
  ];
}

/** The terms in this book. The class's own scheme is always used for the term it is in. */
export function bookTerms(scheme: TermScheme, choice: BookChoice = {}): BookTerm[] {
  const now = choice.number ?? null;
  const wanted = choice.terms?.length ? [...choice.terms].sort() : [now];
  const keep = (weeks: BookWeek[]) => weeks.filter((week) => !choice.skip?.includes(week.key));
  return wanted.flatMap((number) => {
    if (number === now) return [{ number, label: choice.session?.find((term) => term.number === now)?.label ?? scheme.termLabel, weeks: keep(bookWeeks(scheme)) }];
    const term = choice.session?.find((item) => item.number === number);
    return term?.weeks.length ? [{ number, label: term.label, weeks: keep(term.weeks.filter((week) => !week.carried).map((week) => ({ ...week, label: `Week ${week.week}`, key: `${number}:${week.week}` }))) }] : [];
  }).filter((term) => term.weeks.length > 0);
}
const withRoad = (choice: BookChoice) => !!choice.session?.length;
const isLast = (terms: BookTerm[]) => terms.some((term) => term.number === 3);

const isProject = (week: BookWeek) => week.kind === 'project' || (week.kind === 'exam' && /\bproject\b/i.test(week.topic));
const twoPages = (scheme: TermScheme, week: BookWeek, pages: BookChoice['pages'] = 'auto') => week.kind === 'lesson'
  && (pages === 'two' || (pages === 'auto' && ['middle', 'older'].includes(classLevel(scheme.className).level)));

/** Pages, and what one copy costs in ink and paper. Binding is extra: it has not been quoted. */
export function termBookCost(scheme: TermScheme, choice: BookChoice = {}): { pages: number; perCopy: number } {
  const terms = bookTerms(scheme, choice);
  const weeks = terms.flatMap((term) => term.weeks);
  // Each term opens with its topics and its team project, and closes with what was made.
  const inside = weeks.length + weeks.filter((week) => twoPages(scheme, week, choice.pages)).length + terms.length * 3
    + (withRoad(choice) ? 1 : 0) + (withRoad(choice) && isLast(terms) ? 1 : 0);
  return { pages: inside + 1, perCopy: PRINT_COST.colour + inside * PRINT_COST.mono };
}

const bullets = (items: string[], most: number) =>
  `<ul class="tb-list">${items.slice(0, most).map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`;

const step = (number: number, title: string, words: string) =>
  `<div class="m-step"><span class="m-step-n">${number}</span><div><b>${title}</b><p>${esc(words)}</p></div></div>`;

const DONE = `<div class="done"><span class="done-box"></span><span class="done-label">Level 1 done</span><span class="done-box"></span><span class="done-label">Level 2 done</span><span class="done-sign">Teacher</span></div>`;

/** One page for young classes, two from Basic 4. The class task says what each level does. */
function lessonPages(scheme: TermScheme, week: BookWeek, index: number, eyebrow: string, foot: string, pages: BookChoice['pages'], used: Activity[]): string {
  const levels = lessonLevels(week.task, scheme.className, scheme.courseTitle);
  const written = /\blevel\s*2\b/i.test(week.task ?? '');
  const task = says(`In class: ${esc(written ? levels.one : week.task || 'follow your teacher, then make it again on your own.')}`);
  const activity = freshActivity(lessonActivity(week, scheme), used);
  used.push(activity);
  // Different numbers from the home sheet, so nobody can copy one from the other.
  const seed = (index + 1) * 104729;
  if (!twoPages(scheme, week, pages)) return monoPage(week.topic, eyebrow, `${task}${remember(week)}${levelOne(week, scheme, seed)}${levelTwo(activity)}${DONE}`, foot);
  return `${monoPage(week.topic, `${eyebrow} · Learn it`, `${remember(week, 'What I learned')}${levelOne(week, scheme, seed, 2)}
    ${part('Write it out', `<p>Write the most important part of today’s code or plan. Beside each line, say what it does.</p><div class="tb-code"><div><b>My work</b>${ruledLines(4)}</div><div><b>What it does</b>${ruledLines(4)}</div></div>`, 'ps-main tb-write')}
    <div class="ps-end"><div><b>How did it go? Colour one.</b><div>${FACES}</div></div><div><b>I still want to ask</b><i></i></div></div>`, foot)}
  ${monoPage(week.topic, `${eyebrow} · Make it`, `${written ? says(`Level 1: ${esc(levels.one)} Level 2: ${esc(levels.two)}`) : task}${levelTwo(activity)}
    ${part('Test it and make it better', `<table class="tb-test"><thead><tr><th>What I tried</th><th>What happened</th><th>What I changed</th></tr></thead><tbody>${'<tr><td></td><td></td><td></td></tr>'.repeat(3)}</tbody></table>`)}
    <div class="ac-line"><b>I showed it to</b><i class="ac-fill"></i><b>They said</b><i class="ac-fill" style="flex:2"></i></div>${DONE}`, foot)}`;
}

function weekPage(scheme: TermScheme, week: BookWeek, steps: TeamStep[], index: number, foot: string, pages: BookChoice['pages'], used: Activity[]): string {
  const eyebrow = [week.label, week.starts, week.kind === 'lesson' ? '' : WEEK_KIND_LABELS[week.kind], steps.length ? `Team: ${steps.map((step) => step.label).join(', ')}` : ''].filter(Boolean).join(' · ');
  if (week.kind === 'lesson') return lessonPages(scheme, week, index, eyebrow, foot, pages, used);
  const aims = week.goals.length ? week.goals : week.points;
  const page = (body: string) => monoPage(week.topic, eyebrow, body + doneBox(), foot);

  // Many terms end with a project in the examination week.
  if (!isProject(week)) {
    return page(`${week.points.length ? `<div class="m-panel"><b>Get ready for these</b>${bullets(week.points, 6)}</div>` : ''}
      ${twoColumnGrid('I know this well', 'I will practise this')}
      <div class="m-panel"><b>My teacher’s advice</b>${ruledLines(3)}</div>`);
  }
  return page(`${week.task ? step(1, 'Make it', week.task) : aims.length ? `<div class="m-panel"><b>What to make</b>${bullets(aims, 4)}</div>` : ''}
    ${drawBox('My plan, or a drawing of what I made')}
    <div class="m-panel"><b>The hardest part, and how I solved it</b>${ruledLines(4)}</div>`);
}

/** The team's own page: who is in it, and which lesson each step goes with. */
function teamPage(scheme: TermScheme, weeks: BookWeek[], steps: TeamStep[][], name: string, foot: string): string {
  return monoPage('Our team project', name, `<p class="m-lede">Your teacher ticks each step when the whole team has finished it.</p>
    <div class="ac-line"><b>Our team is called</b><i class="ac-fill"></i></div>
    <div class="tm-who">${[1, 2, 3, 4, 5, 6].map((n) => `<div class="ac-line"><b>${n}</b><i class="ac-fill"></i></div>`).join('')}</div>
    <p><b>We take turns to be:</b> ${esc(TEAM_KINDS[teamKindFor(scheme.courseTitle)].roles.join(', '))}.</p>
    <table class="tb-plan tm-steps"><tbody>${weeks.flatMap((week, i) => steps[i].map((step) => `<tr><td>${esc(week.label)}</td><td><b>${esc(step.label)}</b><br>${esc(step.ready)}</td><td><span class="done-box"></span></td></tr>`)).join('')}</tbody></table>
    <div class="m-panel tb-goal"><b>The part I did myself</b>${ruledLines(2)}</div>`, foot);
}

/** The whole course on one page: three terms, one certificate. This book's terms are marked. */
function roadPage(scheme: TermScheme, session: readonly SessionTerm[], terms: BookTerm[]): string {
  const legs = session.map((term) => {
    const here = terms.some((item) => item.number === term.number);
    const topics = term.weeks.filter((week) => week.kind === 'lesson' && !week.carried).map((week) => week.topic);
    return `<div class="rd-leg"><span class="rd-n">${term.number}</span><div class="rd-body"><h3>${term.label}${here ? '<em>In this book</em>' : ''}</h3>
      ${topics.length ? `<ul>${topics.slice(0, 12).map((topic) => `<li>${esc(topic.length > 62 ? `${topic.slice(0, 60).trimEnd()}…` : topic)}</li>`).join('')}</ul>` : '<p>Your teacher will tell you these topics.</p>'}
      <div class="ac-line"><b>My project this term</b><i class="ac-fill"></i></div>
      <div class="rd-sign"><span class="done-box"></span><b>Term project shown</b><b>Teacher</b><i class="ac-fill"></i><b>Date</b><i class="ac-fill"></i></div></div></div>`;
  }).join('');
  return monoPage('My road to the certificate', scheme.courseTitle, `${says('One course, three terms. Finish each term, show your project and get it signed.')}
    <div class="rd">${legs}<div class="rd-leg rd-end"><span class="rd-n">★</span><div class="rd-body"><h3>${esc(scheme.courseTitle)} certificate</h3><p>After all three terms are signed, the academy checks my results and my projects.</p></div></div></div>`, scheme.courseTitle);
}

/** Only in a book that reaches Third Term. It helps the check; it is not the certificate. */
const readyPage = (scheme: TermScheme) => monoPage('Am I ready for my certificate?', scheme.courseTitle, `
    <p class="m-lede">Fill this in with your teacher at the end of Third Term.</p>
    <table class="tb-plan"><tbody>${['My First Term project works and I can explain it', 'My Second Term project works and I can explain it', 'My Third Term project works and I can explain it', 'I can read, find, write with help and write alone', 'My reports for all three terms are ready'].map((item) => `<tr><td colspan="2">${item}</td><td><span class="done-box"></span></td></tr>`).join('')}</tbody></table>
    <table class="plog"><thead><tr><th>My three best projects</th><th>What it does</th><th>Who has used it</th></tr></thead><tbody>${'<tr><td></td><td></td><td></td></tr>'.repeat(3)}</tbody></table>
    <div class="m-panel tb-goal"><b>What I can do now that I could not do in First Term</b>${ruledLines(4)}</div>
    <div class="m-panel"><b>For the teacher</b><div class="ac-line"><span>Name and signature</span><i class="ac-fill"></i><span>Date</span><i class="ac-fill" style="flex:.4"></i></div></div>`, scheme.courseTitle);

export function buildTermBookHTML(scheme: TermScheme, choice: BookChoice = {}): string {
  const terms = bookTerms(scheme, choice);
  const span = terms.length > 1 ? `${terms[0].label} to ${terms[terms.length - 1].label}` : terms[0] && terms[0].number !== (choice.number ?? null) ? terms[0].label : scheme.termLabel;
  const cover = colourPage(`<div class="cov">
      <div class="cov-top"><div class="cov-brand">${esc(brandContact.displayName)}</div><div class="cov-year">${esc(span)}</div></div>
      <div class="cov-mid">
        <h1 class="cov-title">${esc(scheme.courseTitle)}</h1>
        <p class="cov-sub">My activity book</p>
      </div>
      <div class="cov-name">
        <label>This book belongs to</label><div class="cov-rule"></div>
        <label>My class</label><div class="cov-rule"></div>
        <label>My school</label><div class="cov-rule"><span class="cov-filled">${esc(scheme.schoolName)}</span></div>
      </div>
    </div>`);
  const used: Activity[] = [];
  let lesson = 0;
  const inside = terms.map((term) => {
    const name = terms.length === 1 ? span : term.label;
    const foot = `${scheme.courseTitle} · ${name}`;
    const plan = monoPage('What I will learn', name, `
      <p class="m-lede">Every lesson has its own page. Tick it when the work is done.</p>
      <table class="tb-plan"><tbody>${term.weeks.map((week) => `<tr><td>${esc(week.label)}</td><td>${esc(week.topic)}</td><td><span class="done-box"></span></td></tr>`).join('')}</tbody></table>
      <div class="m-panel tb-goal"><b>My goal for this term</b>${ruledLines(4)}</div>`, foot);
    const steps = stepsInWeeks(teamKindFor(scheme.courseTitle), term.weeks);
    const end = monoPage('What I made this term', 'Show this page at home', `
      <table class="plog"><thead><tr><th>What I made</th><th>Date</th><th>Who I showed</th></tr></thead>
      <tbody>${'<tr><td></td><td></td><td></td></tr>'.repeat(6)}</tbody></table>
      <div class="m-panel tb-goal"><b>I am most proud of</b>${ruledLines(3)}</div>
      <div class="m-panel tb-goal"><b>A word from my parent</b>${ruledLines(3)}</div>`, foot);
    return [plan, teamPage(scheme, term.weeks, steps, name, foot), ...term.weeks.map((week, i) => weekPage(scheme, week, steps[i], lesson++, foot, choice.pages, used)), end].join('\n');
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(scheme.courseTitle)} activity book, ${esc(span)}</title>
<style>${STYLES}${SHEET_STYLES}
  .tb-code { flex: 1; display: grid; grid-template-columns: 1.3fr 1fr; gap: 6mm; font-size: 11.5pt; } .tb-code > div { display: flex; flex-direction: column; } .m-body .tb-write .lines { flex: 1; display: flex; min-height: 21mm; } .m-body .tb-write .line { margin-top: 0; }
  .tb-test { width: 100%; border-collapse: collapse; font-size: 11pt; } .tb-test th, .tb-test td { border: 1.5px solid #000000; padding: 1mm 2mm; text-align: left; width: 33%; } .tb-test td { height: 12mm; }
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
${withRoad(choice) ? roadPage(scheme, choice.session!, terms) : ''}
${inside}
${withRoad(choice) && isLast(terms) ? readyPage(scheme) : ''}
</body></html>`;
}
