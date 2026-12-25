/**
 * One page a learner can do at home with a pencil, for a lesson they missed or did not finish.
 *
 * No computer, one ink, and no task that belongs only to the teacher. The puzzle in the middle is
 * chosen from the topic, so a week on scores and a week on web pages do not look like the same
 * sheet twice, and each puzzle practises the real idea away from the screen.
 */
import type { SchemeWeek, TermScheme } from '@/lib/academic/term-scheme';
import { buildRounds, type Round } from '@/lib/practice/game';
import { classLevel } from '@/lib/practice/steps';
import { esc, monoPage, ruledLines, STYLES } from './workbook-html';

export type PuzzleKind = 'score' | 'pattern' | 'choice' | 'sort' | 'screen' | 'chart' | 'lights' | 'story';

/** The same puzzle in words, for a phone that cannot open the picture or a teacher with a board. */
const IN_WORDS: Record<PuzzleKind, string> = {
  score: 'The score starts at 0. Add 1, add 1, add 5, then take away 2. Write the score after each step.',
  pattern: 'Draw circle, square, circle, square. Draw the next four shapes. Then make your own pattern.',
  choice: 'Finish this: If it is raining, then I ... else I ... Then write two of your own.',
  sort: 'Pick two groups, such as fruits and shoes. Draw four examples of each. Then draw one that could trick a computer.',
  screen: 'Draw a phone screen with a title, a picture and a button. Write what happens when you tap the button.',
  chart: 'Ask ten people for their favourite food. Draw one box for each person, in rows, to make a chart.',
  lights: 'Draw a square of 5 by 5 dots. Colour some to make a heart or an arrow. Write when it should light up.',
  story: 'Draw three boxes: First, Then, At the end. Draw what happens in each one.',
};

/** First match wins, so the narrower ideas come before the wide ones. */
const PUZZLES: ReadonlyArray<[PuzzleKind, RegExp]> = [
  ['lights', /\b(micro:?bit|leds?|lights?|sensors?|robots?|circuits?|arduino|alarms?|buttons and)\b/i],
  ['sort', /\b(ai|machine learning|train(ing)?|classif\w*|sort(s|er|ing)?|models?|recogni\w*)\b/i],
  ['chart', /\b(charts?|graphs?|data|survey\w*|statistics|pandas)\b/i],
  ['pattern', /\b(loops?|repeat\w*|patterns?|for loop|while)\b/i],
  ['choice', /\b(if|else|conditions?|conditionals?|decisions?|quiz\w*|selection|logic|booleans?)\b/i],
  ['score', /\b(variables?|scores?|count\w*|numbers?|maths?|calculat\w*|lives|levels?|timers?)\b/i],
  ['screen', /\b(web\w*|html|css|apps?|pages?|screens?|design\w*|ui|ux|forms?|buttons?|interface)\b/i],
];

export function puzzleFor(week: Pick<SchemeWeek, 'topic' | 'points'>): PuzzleKind {
  const find = (text: string) => PUZZLES.find(([, words]) => words.test(text))?.[0];
  return find(week.topic) ?? find(week.points.join(' ')) ?? 'story';
}

/**
 * The practice as a short message a parent can follow without help: two steps on a phone, or an
 * exercise book for a home with no smartphone or data. Complete without the picture.
 */
export function practiceWords(week: Pick<SchemeWeek, 'topic' | 'points'>, link?: string | null): string {
  const book = `${IN_WORDS[puzzleFor(week)]} The teacher will look at the book in the next lesson.`;
  return [
    `Home practice: ${week.topic}`,
    link ? `1. Tap this link. No password is needed.\n${link}\n2. Type your child’s name and let them play. It takes three minutes.` : '',
    link ? `No smartphone or data? Use an exercise book instead. ${book}` : `In an exercise book, with no printer or computer: ${book}`,
  ].filter(Boolean).join('\n\n');
}

const svg = (width: number, height: number, body: string, cls = '') =>
  `<svg class="${cls}" viewBox="0 0 ${width} ${height}" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const ROBOT = svg(90, 104, `
  <path d="M45 16V7"/><circle cx="45" cy="5" r="3" fill="#000000"/>
  <rect x="16" y="16" width="58" height="42" rx="12"/>
  <circle cx="34" cy="35" r="7"/><circle cx="36" cy="35" r="2.6" fill="#000000"/><circle cx="57" cy="35" r="7"/><circle cx="59" cy="35" r="2.6" fill="#000000"/>
  <path d="M36 48q9 7 18 0"/><path d="M16 32h-6v12h6M74 32h6v12h-6"/>
  <rect x="25" y="62" width="40" height="28" rx="6"/><path d="M45 69l2.4 4.8 5.3.6-4 3.6 1.1 5.2-4.8-2.6-4.8 2.6 1.1-5.2-4-3.6 5.3-.6z"/>
  <path d="M25 68q-13 2-13 14M65 68q15-3 15-16"/><circle cx="80" cy="49" r="3"/><path d="M35 90v9h-7M55 90v9h7"/>`, 'ps-robot');

const face = (mouth: string, label: string) =>
  `<span class="ps-face">${svg(40, 40, `<circle cx="20" cy="20" r="17"/><circle cx="14" cy="16" r="1.6" fill="#000000"/><circle cx="26" cy="16" r="1.6" fill="#000000"/><path d="${mouth}"/>`)}<span>${label}</span></span>`;

const blank = (width: number) => `<span class="ps-blank" style="width:${width}mm"></span>`;
const grid = (cols: number, rows: number, cell: (x: number, y: number) => string) =>
  Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (__, x) => cell(x, y)).join('')).join('');

const shape = (kind: number, x: number) => [
  `<circle cx="${x}" cy="24" r="14"/>`, `<rect x="${x - 13}" y="11" width="26" height="26"/>`, `<path d="M${x} 9l15 28h-30z"/>`,
][kind];

const PUZZLE: Record<PuzzleKind, { title: string; ask: string; body: string }> = {
  score: {
    title: 'You are the computer', ask: 'The score starts at 0. Follow each line and write the new score.',
    body: `<table class="ps-trace"><tbody>${[['Catch a mango', 'add 1'], ['Catch another mango', 'add 1'], ['Find a star', 'add 5'], ['Touch a thorn', 'take away 2'], ['Make up your own', '']]
      .map(([what, change]) => `<tr><td>${what}</td><td>${change || blank(26)}</td><td>Score: <span class="ps-box"></span></td></tr>`).join('')}</tbody></table>`,
  },
  pattern: {
    title: 'Keep the pattern going', ask: 'Draw the next shapes. Then make your own pattern on the empty line.',
    body: [[0, 1, 0, 1], [0, 1, 2, 0], [2, 2, 1, 2]].map((row) => svg(400, 48,
      row.map((kind, i) => shape(kind, 24 + i * 50)).join('') + [4, 5, 6, 7].map((i) => `<rect x="${4 + i * 50}" y="4" width="40" height="40" rx="6" stroke-dasharray="4 4" stroke="#777777"/>`).join(''), 'ps-row')).join('')
      + `<div class="ps-own"></div>`,
  },
  choice: {
    title: 'If this, then that', ask: 'Computers make choices like these. Finish them, then write your own.',
    body: `<ul class="ps-rules"><li><b>If</b> it is raining, <b>then</b> I ${blank(44)} <b>else</b> I ${blank(38)}</li><li><b>If</b> the answer is right, <b>then</b> the game ${blank(30)} <b>else</b> it ${blank(34)}</li><li><b>If</b> ${blank(48)} <b>then</b> ${blank(42)} <b>else</b> ${blank(32)}</li></ul>`,
  },
  sort: {
    title: 'Teach the computer to sort', ask: 'Pick two groups, such as fruits and shoes. Draw four examples of each.',
    body: `<div class="ps-two">${[1, 2].map(() => `<div><span>Group: ${blank(44)}</span><div class="ps-four"><i></i><i></i><i></i><i></i></div></div>`).join('')}</div><p class="ps-extra">What picture could trick the computer? ${blank(78)}</p>`,
  },
  screen: {
    title: 'Design your screen', ask: 'Draw what people will see. Add a title, a picture and a button. Then say what each part does.',
    body: `<div class="ps-screen">${svg(120, 190, '<rect x="4" y="4" width="112" height="182" rx="14"/><path d="M48 13h24"/><rect x="12" y="22" width="96" height="146"/><circle cx="60" cy="177" r="5"/>')}<div><b>The title says</b>${ruledLines(1)}<b>When you tap the button</b>${ruledLines(2)}<b>Who is it for?</b>${ruledLines(1)}</div></div>`,
  },
  chart: {
    title: 'Ask, count, draw', ask: 'Ask ten people one question, such as their favourite food. Colour one box for each person.',
    body: `<p class="ps-extra">My question: ${blank(110)}</p>${svg(430, 150, grid(10, 4, (x, y) => `<rect x="${112 + x * 31}" y="${6 + y * 35}" width="27" height="27" rx="4"/>`) + [0, 1, 2, 3].map((y) => `<path d="M4 ${31 + y * 35}h96" stroke="#777777"/>`).join(''), 'ps-chart')}<p class="ps-extra">Most people said ${blank(60)}</p>`,
  },
  lights: {
    title: 'Light up the board', ask: 'Colour the dots to make a picture, such as a heart or an arrow. Make two that move, like a cartoon.',
    body: `<div class="ps-boards">${['First', 'Then'].map((label) => `<div>${svg(150, 150, `<rect x="3" y="3" width="144" height="144" rx="14"/>${grid(5, 5, (x, y) => `<circle cx="${27 + x * 24}" cy="${27 + y * 24}" r="8.5"/>`)}`)}<span>${label}</span></div>`).join('')}<div class="ps-when"><b>It lights up when</b>${ruledLines(2)}<b>It stops when</b>${ruledLines(1)}</div></div>`,
  },
  story: {
    title: 'Plan it like a comic', ask: 'Draw what happens. Add speech bubbles if someone talks.',
    body: `<div class="ps-comic">${['First', 'Then', 'At the end'].map((label) => `<div><span>${label}</span></div>`).join('')}</div>`,
  },
};

/** A phone question as pencil work: circle the answer, in one ink, with no coloured pictures. */
const inPencil = (text: string) => text.replace(/🍎/gu, 'apple').replace(/print\("⭐"\)/gu, 'print("*")').replace(/❓/gu, '____')
  .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '').split('\n').map((line) => line.replace(/^( *) (?=\S)/, '$1').trimEnd()).filter((line) => line.trim()).join('\n');
const circleOne = (title: string, round: Round) => {
  const show = inPencil(round.show);
  return `<div class="ps-q"><p><b>${title}</b> ${esc(round.say.replace(/\bTap\b/g, 'Circle'))}</p>${show ? `<pre>${esc(show)}</pre>` : ''}<div>${round.options.map((item) => `<pre>${esc(inPencil(item))}</pre>`).join('')}</div></div>`;
};

export function buildPracticeSheetHTML(scheme: Pick<TermScheme, 'courseTitle' | 'termLabel' | 'className'>, week: SchemeWeek): string {
  const read = (week.points.length ? week.points : week.goals).slice(0, 3);
  const kind = puzzleFor(week);
  const puzzle = PUZZLE[kind];
  const { level, mixed } = classLevel(scheme.className);
  const writes = level !== 'first';
  // The same questions every time this week is printed.
  const rounds = buildRounds({ kind, topic: week.topic }, { level, writes, harder: false }, week.week * 7919);
  const of = (step: 1 | 2 | 3) => rounds.filter((round) => round.step === step);
  const climb = [circleOne('Read it.', of(1)[0]), circleOne('Find it.', of(2)[0]), writes ? circleOne(mixed ? 'Fill the gap (from Basic 2).' : 'Fill the gap.', of(3)[0]) : circleOne('Find one more.', of(2)[1])].join('');
  // A teenager should not be handed a small child's page.
  const older = /\b(jss?|sss?)\s*\d/i.test(scheme.className);
  const hello = older
    ? 'Ten minutes and a pencil. No printer? Work from your phone and write in an exercise book.'
    : 'Hello! Get a pencil. No printer? Draw it in your exercise book!';
  let n = 0;
  const part = (title: string, body: string, cls = '') =>
    `<div class="ps-part ${cls}"><h3><span>${(n += 1)}</span>${title}</h3>${body}</div>`;
  const body = `
    <div class="ps-hello">${ROBOT}<p>${hello}</p></div>
    <div class="ps-name"><span>My name</span><i></i><span>Date</span><i></i></div>
    ${read.length ? part('Remember', `<ul class="ps-points">${read.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`) : ''}
    ${part('Level 1', `<div class="ps-climb">${climb}</div>`)}
    ${part(`Level 2: ${puzzle.title}`, `<p>${puzzle.ask}</p>${puzzle.body}`, 'ps-main')}
    <div class="ps-end"><div><b>How did it go? Colour one.</b><div>${face('M12 24q8 9 16 0', 'I got it')}${face('M13 27h14', 'Nearly')}${face('M12 29q8-8 16 0', 'I need help')}</div></div>
      <div><b>I explained it to</b><i></i><span>Bring this to the next lesson.</span></div></div>`;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Practice sheet: ${esc(week.topic)}</title>
<style>${STYLES}
  .page:last-child { page-break-after: auto; }
  .page-mono { overflow-wrap: anywhere; }
  .page { padding: 12mm 15mm; }
  .m-head { margin-bottom: 4mm; }
  .m-body { display: flex; flex-direction: column; gap: 3mm; }
  .m-body p { margin: 0; font-size: 11.5pt; line-height: 1.4; }
  .ps-hello { display: flex; align-items: center; gap: 5mm; }
  .ps-robot { width: 16mm; flex: none; }
  .ps-hello p { position: relative; border: 2px solid #000000; border-radius: 5mm; padding: 2.5mm 5mm; font-size: 13pt; font-weight: 700; }
  .ps-hello p::before { content: ""; position: absolute; left: -3.2mm; top: 50%; width: 5mm; height: 5mm; margin-top: -2.5mm; background: #ffffff; border-left: 2px solid #000000; border-bottom: 2px solid #000000; transform: rotate(45deg); }
  .ps-name { display: flex; align-items: flex-end; gap: 3mm; font-size: 11pt; font-weight: 700; }
  .ps-name i, .ps-end i { flex: 1; border-bottom: 1.5px solid #000000; height: 7mm; }
  .ps-name i:last-child { flex: .45; }
  .ps-part { border: 2px solid #000000; border-radius: 4mm; padding: 2.4mm 5mm; }
  .ps-part h3 { display: flex; align-items: center; gap: 3mm; margin: 0 0 2mm; font-size: 14pt; }
  .ps-part h3 span { width: 8mm; height: 8mm; flex: none; border-radius: 50%; background: #000000; color: #ffffff; text-align: center; line-height: 8mm; font-size: 12pt; }
  .ps-climb { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5mm; } .ps-q { display: flex; flex-direction: column; gap: 1.5mm; } .ps-q p { font-size: 10.5pt; line-height: 1.3; }
  .ps-q pre { margin: 0; font-family: Consolas, 'Courier New', monospace; font-size: 10pt; line-height: 1.3; white-space: pre-wrap; } .ps-q > pre { border-left: 2px solid #000000; padding-left: 2mm; }
  .ps-q > div { display: flex; flex-wrap: wrap; gap: 1.5mm; margin-top: auto; } .ps-q > div pre { border: 1.5px solid #000000; border-radius: 3mm; padding: 1mm 2.5mm; }
  .ps-main { flex: 1; display: flex; flex-direction: column; gap: 3mm; min-height: 0; }
  .ps-main h3 { margin: 0; }
  .ps-points { list-style: none; margin: 0; padding: 0; font-size: 12pt; line-height: 1.5; }
  .ps-points li { position: relative; padding-left: 7mm; }
  .ps-points li::before { content: "★"; position: absolute; left: 0; }
  .m-body .lines { flex: none; display: block; min-height: 0; padding: 0; }
  .m-body .line { margin-top: 8mm; }
  .ps-blank { display: inline-block; border-bottom: 1.5px solid #000000; height: 6mm; vertical-align: baseline; }
  .ps-box { display: inline-block; width: 16mm; height: 9mm; border: 2px solid #000000; border-radius: 2mm; vertical-align: middle; }
  .ps-trace { width: 100%; flex: 1; border-collapse: collapse; font-size: 12.5pt; }
  .ps-trace td { border-bottom: 1px dashed #777777; padding: .8mm 2mm; } .ps-trace td:nth-child(2) { font-weight: 800; }
  .ps-row { height: 14mm; align-self: flex-start; } .ps-own { flex: 1; min-height: 14mm; border: 2px dashed #777777; border-radius: 3mm; }
  .ps-rules { list-style: none; margin: 0; padding: 0; flex: 1; display: flex; flex-direction: column; justify-content: space-evenly; font-size: 12.5pt; line-height: 2; }
  .ps-two { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; font-size: 12pt; font-weight: 700; }
  .ps-two > div { display: flex; flex-direction: column; gap: 2mm; } .ps-four { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 2.5mm; } .ps-four i { border: 2px dashed #777777; border-radius: 3mm; }
  .ps-screen { flex: 1; min-height: 0; display: flex; gap: 8mm; font-size: 12pt; } .ps-screen svg { height: 72mm; flex: none; } .ps-screen > div { flex: 1; display: flex; flex-direction: column; justify-content: space-evenly; }
  .ps-chart { width: 100%; max-height: 62mm; }
  .ps-boards { flex: 1; display: flex; align-items: center; gap: 6mm; font-size: 12pt; font-weight: 700; } .ps-boards > div { text-align: center; } .ps-boards svg { width: 48mm; display: block; } .ps-boards .ps-when { flex: 1; text-align: left; }
  .ps-comic { flex: 1; display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; } .ps-comic > div { border: 2px solid #000000; border-radius: 2mm; } .ps-comic span { display: inline-block; background: #000000; color: #ffffff; font-weight: 700; font-size: 11pt; padding: 1mm 3mm; border-radius: 0 0 2mm 0; }
  .ps-end { display: grid; grid-template-columns: 1.4fr 1fr; gap: 8mm; font-size: 11.5pt; } .ps-end > div { display: flex; flex-direction: column; } .ps-end > div > div { display: flex; gap: 6mm; margin-top: 1.5mm; }
  .ps-face { display: flex; align-items: center; gap: 1.5mm; font-size: 10.5pt; } .ps-face svg { width: 10mm; } .ps-end span { margin-top: 1mm; }
</style></head><body>
${monoPage(week.topic, `Practice sheet · Week ${week.week}`, body, `${scheme.courseTitle} · ${scheme.className}`)}
</body></html>`;
}
