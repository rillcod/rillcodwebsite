/**
 * One page a learner can do at home with a pencil, from a printer, a phone picture or a school board.
 *
 * Level 1 asks them to read, find and fill the gap. Level 2 is something to make. Both come from
 * what the lesson taught, and the activity book uses the same parts, so every learner meets the
 * same kind of page in class and at home.
 */
import type { SchemeWeek, TermScheme } from '@/lib/academic/term-scheme';
import type { Round } from '@/lib/practice/ask';
import { ideaFor } from '@/lib/practice/code-questions';
import { climbRounds } from '@/lib/practice/game';
import { classLevel } from '@/lib/practice/steps';
import { ACTIVITY_STYLES, activityFor, filmTask, svg, type Activity } from './activities';
import { esc, monoPage, ruledLines, STYLES } from './workbook-html';

type Lesson = Pick<SchemeWeek, 'topic' | 'points'>;
/** The class and the course. The course decides what kind of work it is. */
export type Place = Partial<Pick<TermScheme, 'className' | 'courseTitle'>>;

/** What this class makes for this lesson. */
export const lessonActivity = (week: Lesson, place: Place = {}): Activity =>
  (/\bfilm\b/i.test(place.courseTitle ?? '') ? filmTask(week.topic) : null) ?? activityFor(ideaFor({ ...week, course: place.courseTitle }, classLevel(place.className ?? '').level));

/**
 * The practice as a short message a parent can follow without help: two steps on a phone, or an
 * exercise book for a home with no smartphone or data. Complete without the picture.
 */
export function practiceWords(week: Lesson, link?: string | null, place: Place = {}, team = ''): string {
  const book = `${lessonActivity(week, place).words} The teacher will look at the book in the next lesson.`;
  return [
    `Home practice: ${week.topic}`,
    link ? `1. Tap this link. No password is needed.\n${link}\n2. Type your child’s name and let them answer. It takes three minutes.` : '',
    link ? `No smartphone or data? Use an exercise book instead. ${book}` : `In an exercise book, with no printer or computer: ${book}`,
    team ? `Team project this week: ${team}. Ask your child which part is theirs.` : '',
  ].filter(Boolean).join('\n\n');
}

const ROBOT = svg(90, 104, `
  <path d="M45 16V7"/><circle cx="45" cy="5" r="3" fill="#000000"/>
  <rect x="16" y="16" width="58" height="42" rx="12"/>
  <circle cx="34" cy="35" r="7"/><circle cx="36" cy="35" r="2.6" fill="#000000"/><circle cx="57" cy="35" r="7"/><circle cx="59" cy="35" r="2.6" fill="#000000"/>
  <path d="M36 48q9 7 18 0"/><path d="M16 32h-6v12h6M74 32h6v12h-6"/>
  <rect x="25" y="62" width="40" height="28" rx="6"/><path d="M45 69l2.4 4.8 5.3.6-4 3.6 1.1 5.2-4.8-2.6-4.8 2.6 1.1-5.2-4-3.6 5.3-.6z"/>
  <path d="M25 68q-13 2-13 14M65 68q15-3 15-16"/><circle cx="80" cy="49" r="3"/><path d="M35 90v9h-7M55 90v9h7"/>`, 'ps-robot');

const face = (mouth: string, label: string) =>
  `<span class="ps-face">${svg(40, 40, `<circle cx="20" cy="20" r="17"/><circle cx="14" cy="16" r="1.6" fill="#000000"/><circle cx="26" cy="16" r="1.6" fill="#000000"/><path d="${mouth}"/>`)}<span>${label}</span></span>`;
export const FACES = `${face('M12 24q8 9 16 0', 'I got it')}${face('M13 27h14', 'Nearly')}${face('M12 29q8-8 16 0', 'I need help')}`;

export const part = (title: string, body: string, cls = '') => `<div class="ps-part ${cls}"><h3>${title}</h3>${body}</div>`;
/** The robot says it. Words from the curriculum must be escaped by the caller. */
export const says = (words: string, under = '') => `<div class="ps-hello">${ROBOT}<div><p>${words}</p>${under}</div></div>`;

/** What was taught on the left; the learner's own words on the right. */
export function remember(week: Pick<SchemeWeek, 'topic' | 'points' | 'goals'>, title = 'Remember'): string {
  // Four printed lines at most, however long the notes are, so the work below always fits.
  let room = 4;
  const read = (week.points.length ? week.points : week.goals).slice(0, 3).filter((item, index) => (room -= Math.ceil(item.length / 40)) >= 0 || index === 0);
  const mine = `<div><b>In my own words</b>${ruledLines(2)}</div>`;
  return part(title, `<div class="ps-learn">${read.length ? `<ul class="ps-points">${read.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>` : ''}${mine}</div>`);
}

/** A phone question as pencil work: circle the answer, in one ink, with no coloured pictures. */
const inPencil = (text: string) => text.replace(/🍎/gu, 'apple').replace(/print\("⭐"\)/gu, 'print("*")').replace(/❓/gu, '____')
  .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '').split('\n').map((line) => line.replace(/^( *) (?=\S)/, '$1').trimEnd()).filter((line) => line.trim()).join('\n');
function circleOne(title: string, round: Round): string {
  const show = inPencil(round.show);
  return `<div class="ps-q"><p><b>${title}</b> ${esc(round.say.replace(/\bTap\b/g, 'Circle'))}</p>${show ? `<pre>${esc(show)}</pre>` : ''}<div>${round.options.map((item) => `<pre>${esc(inPencil(item))}</pre>`).join('')}</div></div>`;
}

/** Read it, find it, fill the gap. `rows` is how many of each. The same lesson always prints the same questions. */
export function levelOne(week: Lesson, place: Place, seed: number, rows = 1): string {
  const { level, mixed } = classLevel(place.className ?? '');
  const writes = level !== 'first';
  const steps = Array.from({ length: rows }, () => (writes ? [1, 2, 3] : [1, 2, 2]) as Array<1 | 2 | 3>).flat();
  const titles = writes ? ['Read it.', 'Find it.', mixed ? 'Fill the gap (from Basic 2).' : 'Fill the gap.'] : ['Read it.', 'Find it.', 'Find one more.'];
  const questions = climbRounds({ ...week, course: place.courseTitle }, level, steps, seed).map((round, index) => circleOne(titles[index % 3], round)).join('');
  return part('Level 1', `<div class="ps-climb">${questions}</div>${rows > 1 ? '' : '<div class="ac-line"><b>How I worked it out</b><i class="ac-fill"></i></div>'}`);
}

export const levelTwo = (activity: Activity) => part(`Level 2: ${activity.title}`, `<p>${activity.ask}</p>${activity.body}`, 'ps-main');

export function buildPracticeSheetHTML(scheme: Pick<TermScheme, 'courseTitle' | 'termLabel' | 'className'>, week: SchemeWeek): string {
  // A teenager should not be handed a small child's page.
  const hello = classLevel(scheme.className).level === 'older'
    ? 'Get a pencil. No printer? Do it in your exercise book.'
    : 'Hello! Get a pencil. No printer? Draw it in your exercise book!';
  const body = `
    ${says(hello, '<div class="ps-name"><span>My name</span><i></i><span>Date</span><i></i></div>')}
    ${remember(week)}
    ${levelOne(week, scheme, week.week * 7919)}
    ${levelTwo(lessonActivity(week, scheme))}
    <div class="ps-end"><div><b>How did it go? Colour one.</b><div>${FACES}</div></div>
      <div><b>I explained it to</b><i></i><span>Bring this to the next lesson.</span></div></div>`;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Practice sheet: ${esc(week.topic)}</title>
<style>${STYLES}${SHEET_STYLES}
</style></head><body>
${monoPage(week.topic, `Practice sheet · Week ${week.week}`, body, `${scheme.courseTitle} · ${scheme.className}`)}
</body></html>`;
}

/** Shared with the activity book. Narrow margins: the page belongs to the learner's own writing. */
export const SHEET_STYLES = `
  .page:last-child { page-break-after: auto; }
  .page-mono { overflow-wrap: anywhere; padding: 9mm 10mm; }
  .m-title { font-size: 18pt; line-height: 1.15; }
  .m-head { margin-bottom: 3mm; padding-bottom: 2mm; }
  .m-body { gap: 2.6mm; }
  .m-body p { margin: 0; font-size: 11.5pt; line-height: 1.35; }
  .ps-hello { display: flex; align-items: center; gap: 5mm; }
  .ps-robot { width: 15mm; flex: none; }
  .ps-hello > div { flex: 1; } .ps-hello p { position: relative; border: 2px solid #000000; border-radius: 5mm; padding: 1.6mm 5mm; font-size: 12pt; font-weight: 700; }
  .ps-hello p::before { content: ""; position: absolute; left: -3.2mm; top: 50%; width: 5mm; height: 5mm; margin-top: -2.5mm; background: #ffffff; border-left: 2px solid #000000; border-bottom: 2px solid #000000; transform: rotate(45deg); }
  .ps-name { display: flex; align-items: flex-end; gap: 3mm; font-size: 11pt; font-weight: 700; }
  .ps-name i, .ps-end i { flex: 1; border-bottom: 1.5px solid #000000; height: 7mm; } .ps-name i:last-child { flex: .45; }
  .ps-part { border: 2px solid #000000; border-radius: 4mm; padding: 2mm 4mm 2.4mm; }
  .ps-part h3 { display: inline-block; margin: -2mm 0 1.6mm -4mm; padding: 1mm 5mm 1.2mm 4mm; border-radius: 3.4mm 0 4mm 0; background: #000000; color: #ffffff; font-size: 12.5pt; }
  .ps-main { flex: 1; display: flex; flex-direction: column; gap: 2.4mm; min-height: 0; } .ps-main h3 { align-self: flex-start; margin-bottom: 0; }
  .ps-learn { display: flex; gap: 6mm; font-size: 11.5pt; } .ps-learn > * { flex: 1; } .ps-learn > div { display: flex; flex-direction: column; }
  .ps-points { list-style: none; margin: 0; padding: 0; line-height: 1.45; } .ps-points li { position: relative; padding-left: 6mm; } .ps-points li::before { content: "★"; position: absolute; left: 0; }
  .m-body .ps-part .lines { flex: none; display: block; min-height: 0; padding: 0; } .m-body .ps-part .line { margin-top: 7.6mm; }
  .ps-climb { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4mm 0; } .ps-q { display: flex; flex-direction: column; gap: 1.5mm; padding: 0 3.5mm; border-left: 1px solid #999999; } .ps-q:nth-child(3n + 1) { border-left: 0; padding-left: 0; } .ps-q:nth-child(3n) { padding-right: 0; }
  .m-body .ps-q p { font-size: 11pt; line-height: 1.3; }
  .ps-q pre { margin: 0; font-family: Consolas, 'Courier New', monospace; font-size: 10pt; line-height: 1.3; white-space: pre-wrap; } .ps-q > pre { border-left: 2px solid #000000; padding-left: 2mm; }
  .ps-q > div { display: flex; flex-wrap: wrap; gap: 1.5mm; margin-top: auto; } .ps-q > div pre { border: 1.5px solid #000000; border-radius: 3mm; padding: 1mm 2.5mm; }
  .ps-end { display: grid; grid-template-columns: 1.4fr 1fr; gap: 8mm; font-size: 11pt; } .ps-end > div { display: flex; flex-direction: column; } .ps-end > div > div { display: flex; gap: 6mm; margin-top: 1mm; }
  .ps-face { display: flex; align-items: center; gap: 1.5mm; font-size: 10.5pt; } .ps-face svg { width: 9mm; } .ps-end span { margin-top: .5mm; }
${ACTIVITY_STYLES}`;
