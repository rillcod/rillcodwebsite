/**
 * The Level 2 work: something to make by hand, chosen by what the lesson is about.
 *
 * One ink, no computer needed, and always a real task: a shop total, a school website, a video
 * plan. The same activity prints on the practice sheet and in the activity book, and `words` is
 * the version for a home with no printer or smartphone.
 */
import type { Idea } from '@/lib/practice/code-questions';
import { ruledLines } from './workbook-html';

/** The kind of warm-up question the phone practice asks. */
export type PuzzleKind = 'score' | 'pattern' | 'choice' | 'sort' | 'screen' | 'chart' | 'lights' | 'story';
export type Activity = { kind: PuzzleKind; title: string; ask: string; words: string; body: string };

export const svg = (width: number, height: number, body: string, cls = '') =>
  `<svg class="${cls}" viewBox="0 0 ${width} ${height}" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const times = <T,>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));
const grid = (cols: number, rows: number, cell: (x: number, y: number) => string) => times(rows, (y) => times(cols, (x) => cell(x, y)).join('')).join('');
const fill = '<i class="ac-fill"></i>';
/** A labelled line, or a labelled box that grows, to write in. */
const line = (label: string) => `<div class="ac-line"><b>${label}</b>${fill}</div>`;
const box = (label: string, cls = '') => `<div class="ac-box ${cls}"><b>${label}</b></div>`;

const shape = (kind: number, x: number) => [`<circle cx="${x}" cy="24" r="14"/>`, `<rect x="${x - 13}" y="11" width="26" height="26"/>`, `<path d="M${x} 9l15 28h-30z"/>`][kind];

const comic: Activity = {
  kind: 'story', title: 'Plan it like a comic', ask: 'Draw what happens in your project. Add speech bubbles. Under each box, write the block you will use.',
  words: 'Draw three boxes: First, Then, At the end. Draw what happens in each one. Write what each character says.',
  body: `<div class="ac-comic">${['First', 'Then', 'At the end'].map((label) => `<div><span>${label}</span><em>Block: ${fill}</em></div>`).join('')}</div>`,
};
const journey: Activity = {
  kind: 'pattern', title: 'Plan the journey', ask: 'The cat starts in the middle. Mark a school, a market and a home. Draw the way, then write the steps.',
  words: 'Draw a big cross and put a cat in the middle. Mark a school, a market and a home. Write the steps from one to the next: 3 right, 2 up.',
  body: `<div class="ac-side">${svg(300, 240, `${times(13, (i) => `<path d="M${6 + i * 24} 6v228" stroke="${i === 6 ? '#000000' : '#999999'}" stroke-width="${i === 6 ? 2.5 : 1}"/>`).join('')}${times(10, (i) => `<path d="M6 ${6 + i * 25.33}h288" stroke="#999999" stroke-width="1"/>`).join('')}<path d="M6 120h288" stroke-width="2.5"/><circle cx="150" cy="120" r="8" fill="#ffffff"/><circle cx="147" cy="118" r="1.4" fill="#000000"/><circle cx="153" cy="118" r="1.4" fill="#000000"/><path d="M146 122q4 4 8 0"/>`, 'ac-map')}
    <div>${['To the school', 'To the market', 'To the home'].map((label) => `<b>${label}</b><p class="ac-go">right / left ${fill} up / down ${fill}</p>`).join('')}<b>The hardest turn was</b>${ruledLines(1)}</div></div>`,
};
const pattern: Activity = {
  kind: 'pattern', title: 'Keep the pattern going', ask: 'Draw the next shapes. Then make your own pattern and write it as a repeat.',
  words: 'Draw circle, square, circle, square. Draw the next four shapes. Make your own pattern, then write: repeat how many times, and what.',
  body: `${[[0, 1, 0, 1], [0, 1, 2, 0], [2, 2, 1, 2]].map((row) => svg(560, 48, row.map((kind, i) => shape(kind, 24 + i * 51)).join('') + times(7, (i) => `<rect x="${208 + i * 51}" y="4" width="40" height="40" rx="6" stroke-dasharray="4 4" stroke="#777777"/>`).join(''), 'ac-row')).join('')}
    ${box('My own pattern')}<div class="ac-line"><b>repeat</b>${fill}<b>times: draw</b>${fill}</div>`,
};
const choice: Activity = {
  kind: 'choice', title: 'Make the rules', ask: 'Computers follow rules like these. Finish them, then write rules for your own game.',
  words: 'Finish this: If it is raining, then I ... else I ... Then write two rules for your own game.',
  body: `<div class="ac-rules">${[['it is raining', '', ''], ['the answer is right', '', ''], ['the cat touches a thorn', '', ''], ['', '', '']].map(([when]) => `<p><b>If</b> ${when || fill} <b>then</b>${fill}<b>else</b>${fill}</p>`).join('')}</div>${box('Draw one of your rules working')}`,
};
const trace: Activity = {
  kind: 'score', title: 'You are the computer', ask: 'The score starts at 0. Follow each line and write the new score. Then add two rules of your own.',
  words: 'The score starts at 0. Add 1, add 1, add 5, then take away 2. Write the score after each step. Then add two rules of your own.',
  body: `<table class="ac-trace"><thead><tr><th>What happens</th><th>Change</th><th>New score</th><th>Say why</th></tr></thead><tbody>${[['Catch a mango', 'add 1'], ['Catch another mango', 'add 1'], ['Find a star', 'add 5'], ['Touch a thorn', 'take away 2'], ['', ''], ['', '']]
    .map(([what, change]) => `<tr><td>${what}</td><td>${change}</td><td><span class="ac-num"></span></td><td></td></tr>`).join('')}</tbody></table>`,
};
const recipe: Activity = {
  kind: 'story', title: 'Teach the cat a new trick', ask: 'Give your new block a name. Write its steps. Then use it three times in a little show.',
  words: 'Invent a trick for the cat and give it a name. Write its steps, 1 to 5. Then write a little show that uses the trick three times.',
  body: `<div class="ac-two"><div>${line('define')}${times(5, (i) => line(`${i + 1}`)).join('')}</div><div><b>My show</b>${times(5, (i) => line(`${i + 1}`)).join('')}</div></div>${box('Draw the trick')}`,
};
const lights: Activity = {
  kind: 'lights', title: 'Light up the board', ask: 'Colour the dots to make a picture that moves, like a cartoon. Say what makes each one show.',
  words: 'Draw a square of 5 by 5 dots, three times. Colour some to make a picture that moves. Write what makes each one light up.',
  body: `<div class="ac-boards">${['First', 'Then', 'Last'].map((label) => `<div>${svg(150, 150, `<rect x="3" y="3" width="144" height="144" rx="14"/>${grid(5, 5, (x, y) => `<circle cx="${27 + x * 24}" cy="${27 + y * 24}" r="8.5"/>`)}`)}<b>${label}</b></div>`).join('')}</div>${line('It starts when')}${line('It can help people by')}`,
};
const chart: Activity = {
  kind: 'chart', title: 'Ask, count, draw', ask: 'Ask ten people one question, such as their favourite food. Colour one box for each person.',
  words: 'Ask ten people for their favourite food. Draw one box for each person, in rows, to make a chart. Write what surprised you.',
  body: `${line('My question')}<div class="ac-chart">${times(5, () => `<p>${fill}${times(10, () => '<i></i>').join('')}</p>`).join('')}</div>${line('Most people said')}${line('I was surprised that')}`,
};
const sort: Activity = {
  kind: 'sort', title: 'Teach the computer', ask: 'Pick two groups, such as mangoes and oranges. Draw four examples of each, all a little different.',
  words: 'Pick two groups, such as mangoes and oranges. Draw four examples of each. Then draw one that could trick a computer, and say why.',
  body: `<div class="ac-two ac-groups">${times(2, () => `<div>${line('Group')}<div class="ac-four"><i></i><i></i><i></i><i></i></div></div>`).join('')}</div>${line('A picture that could trick it')}${line('How I would fix that')}`,
};
const screen = (title: string, ask: string, labels: [string, string, string]): Activity => ({
  kind: 'screen', title, ask, words: `Draw a phone screen. ${ask}`,
  body: `<div class="ac-side">${svg(130, 215, '<rect x="4" y="4" width="122" height="207" rx="14"/><path d="M52 13h26"/><rect x="12" y="22" width="106" height="168"/><circle cx="65" cy="200" r="5"/>', 'ac-phone')}<div>${labels.map((label) => `<b>${label}</b>${ruledLines(2)}`).join('')}</div></div>`,
});
const poster: Activity = {
  kind: 'screen', title: 'Design a real poster', ask: 'Make a poster for something at your school. Use one big heading, one picture and only two colours.',
  words: 'Draw a poster for something at your school: one big heading, one picture, the day and the place. Ask someone what they saw first.',
  body: `<div class="ac-side">${box('My poster', 'ac-tall')}<div><b>It is for</b>${ruledLines(1)}<b>What people must see first</b>${ruledLines(1)}<b>Day, time and place</b>${ruledLines(1)}<b>What a friend saw first</b>${ruledLines(1)}</div></div>`,
};
const prompt: Activity = {
  kind: 'choice', title: 'Write a strong prompt', ask: 'Choose a real job, such as a letter or a quiz. Fill in each part, then join them into one prompt.',
  words: 'Choose a real job for AI, such as a letter or a quiz. Write: the job, who it is for, the details and how long. Join them into one prompt. Then write how you will check the answer.',
  body: `${line('The job')}${line('Who it is for')}${line('Details it must use')}${line('How long, and the style')}<div class="ac-box ac-lines"><b>My full prompt</b>${ruledLines(2)}</div>${line('How I will check the answer')}`,
};
const picture: Activity = {
  kind: 'screen', title: 'Direct your own picture', ask: 'Draw the picture in your head first. Then write the prompt that would make it.',
  words: 'Draw a picture you would like AI to make. Then write the prompt: who or what, the place, the style and the colours.',
  body: `<div class="ac-side">${box('The picture in my head', 'ac-tall')}<div><b>Who or what</b>${ruledLines(1)}<b>The place</b>${ruledLines(1)}<b>Style and colours</b>${ruledLines(1)}<b>My full prompt</b>${ruledLines(2)}</div></div>${line('I will tell people it was made with AI by writing')}`,
};
const video: Activity = {
  kind: 'story', title: 'Be the film director', ask: 'Plan a short video about your school or street. Draw each scene and say what the camera does.',
  words: 'Plan a short video about your school or street. Draw three scenes. For each, write what happens, what the camera does and the sound. Then write the prompt for scene 1.',
  body: `<div class="ac-comic ac-film">${times(3, (i) => `<div><span>Scene ${i + 1}</span></div>`).join('')}</div><table class="ac-shots"><tbody>${['What happens', 'Camera, sound'].map((label) => `<tr><th>${label}</th><td></td><td></td><td></td></tr>`).join('')}</tbody></table><div class="ac-box ac-lines"><b>My prompt for scene 1</b>${ruledLines(1)}</div>`,
};
const story: Activity = {
  kind: 'story', title: 'Find a story worth filming', ask: 'Fill in each part with your team. If nobody wants to know what happens next, change the problem.',
  words: 'Plan a story: who it is about, where, what goes wrong and how it ends. Tell it in one minute and ask what the listener wants to know next.',
  body: `${line('It is about')}${line('They want')}${line('But the problem is')}${line('In the end')}<div class="ac-side">${box('Our main character', 'ac-tall')}<div>${['Director', 'Writer', 'Prompt maker', 'Voice', 'Editor'].map(line).join('')}</div></div>`,
};
const script: Activity = {
  kind: 'story', title: 'Write one minute of the script', ask: 'You own one minute of the film. Write who speaks, what they say and what we see. One minute is about 120 words.',
  words: 'Write one minute of a script, about 120 words. For each line, write who speaks, what they say and what we see.',
  body: `<table class="ac-shots ac-tests ac-script"><tbody><tr><th></th><th>Who</th><th>What they say</th><th>What we see</th></tr>${times(5, (i) => `<tr><th>${i + 1}</th><td></td><td></td><td></td></tr>`).join('')}</tbody></table>${line('I read it aloud. It took')}`,
};
const voice: Activity = {
  kind: 'choice', title: 'Direct the voices', ask: 'Choose four lines from your script. Mark how each one should sound, then record it.',
  words: 'Choose four lines from your script. Beside each one, write how it should sound: loud, slow, scared or happy. Read them aloud to someone.',
  body: `<table class="ac-shots ac-tests"><tbody><tr><th></th><th>The line</th><th>How it sounds</th><th>How the picture moves</th></tr>${times(4, (i) => `<tr><th>${i + 1}</th><td></td><td></td><td></td></tr>`).join('')}</tbody></table>${line('A quiet place we can record')}${line('The line I am proudest of')}`,
};
const edit: Activity = {
  kind: 'score', title: 'Cut it like an editor', ask: 'Watch the film with a pen in your hand. Write what to fix and the exact time.',
  words: 'Watch a short video. Write four things you would change, the time of each one and why.',
  body: `<table class="ac-shots ac-tests"><tbody><tr><th></th><th>Time</th><th>What is wrong</th><th>How we fix it</th></tr>${times(4, (i) => `<tr><th>${i + 1}</th><td></td><td></td><td></td></tr>`).join('')}</tbody></table>${line('Our film is now this long')}${line('Words we will show on the screen')}`,
};
const built: Activity = {
  kind: 'story', title: 'Star in “How we built it”', ask: 'Use your real photos and videos from class. Plan 30 to 60 seconds that show people how you did it.',
  words: 'Plan a short video about how you made something. Draw three pictures: the start, the hard part and the finished work. Write what you say in each.',
  body: `<div class="ac-comic">${['We started', 'The hard part', 'We did it'].map((label) => `<div><span>${label}</span></div>`).join('')}</div>${line('What AI got wrong')}${line('How we fixed it')}${line('What I say to the camera, or what my hands show')}${line('Parents who agreed that we may show faces')}`,
};
const advert: Activity = {
  kind: 'screen', title: 'Make two adverts and test them', ask: 'Same film, two different first lines. Show both to ten people and count who wants to watch.',
  words: 'Write two adverts for the same thing, each with a different first line. Show both to ten people. Count how many choose each one.',
  body: `<div class="ac-two"><div>${box('Advert A')}${line('First line')}${line('It says')}${line('Now do this')}${line('Chose it, out of 10')}</div><div>${box('Advert B')}${line('First line')}${line('It says')}${line('Now do this')}${line('Chose it, out of 10')}</div></div>${line('It is for people who')}${line('The better one is, because')}`,
};
const results: Activity = {
  kind: 'chart', title: 'Which advert won?', ask: 'Ask your teacher for the numbers. Work out how many opened the film for every 100 people who saw the advert.',
  words: 'Advert A: 200 people saw it and 10 opened it. Advert B: 100 saw it and 12 opened it. Which is better for every 100 people? Say why.',
  body: `<table class="ac-shots ac-tests"><tbody><tr><th></th><th>Saw it</th><th>Opened it</th><th>For every 100</th></tr>${['A', 'B'].map((label) => `<tr><th>${label}</th><td></td><td></td><td></td></tr>`).join('')}</tbody></table><div class="ac-box ac-lines"><b>My working</b>${ruledLines(2)}</div>${line('The winner is')}${line('I think it won because')}${line('Next time we will change')}`,
};
const judge: Activity = {
  kind: 'chart', title: 'Be a fair judge', ask: 'Score each film out of 10 for each part. Judge the work, not your friends.',
  words: 'Watch two short videos. Score each one out of 10 for story, pictures, sound and editing. Add the scores and write one kind, useful note.',
  body: `<table class="ac-shots ac-tests ac-score"><tbody><tr><th></th>${['Film', 'Story', 'Pictures', 'Sound', 'Editing', 'Total'].map((label) => `<th>${label}</th>`).join('')}</tr>${times(5, (i) => `<tr><th>${i + 1}</th>${'<td></td>'.repeat(6)}</tr>`).join('')}</tbody></table>${line('The best moment was')}${line('One kind, useful note')}${line('What we should bring into our big film')}`,
};
const acts: Activity = {
  kind: 'story', title: 'Build the 15-minute film', ask: 'Three parts, five minutes each. End parts 1 and 2 with something that makes people stay.',
  words: 'Plan a long story in three parts. For each, write what happens and the question it leaves in our minds.',
  body: `<div class="ac-comic">${['Part 1', 'Part 2', 'Part 3'].map((label) => `<div><span>${label}</span></div>`).join('')}</div>${line('Part 1 ends with this question')}${line('Part 2 ends with this question')}${line('Part 3 answers them by')}${line('My team makes the scene where')}`,
};
const shots: Activity = {
  kind: 'choice', title: 'Spend your clips well', ask: 'Your team has 10 AI clips. Use them for moments that must move. Use still pictures for the rest.',
  words: 'You have 10 video clips for a whole film. List the moments that must move and the moments a picture can show.',
  body: `<table class="ac-shots ac-tests"><tbody><tr><th></th><th>The moment</th><th>Clip or picture?</th><th>My prompt</th></tr>${times(5, (i) => `<tr><th>${i + 1}</th><td></td><td></td><td></td></tr>`).join('')}</tbody></table>${line('These words stay the same every time, so our character matches')}${line('Clips we have left')}`,
};
const invite: Activity = {
  kind: 'screen', title: 'Invite other people’s stories', ask: 'Plan the part of your website that asks for stories. Make it safe and easy.',
  words: 'Write a short invitation that asks people for a story. Then write three rules that keep people safe.',
  body: `<div class="ac-side">${box('How it looks on the page', 'ac-tall')}<div>${line('We want stories about')}${line('The adult who gets them')}${line('We never ask for')}${line('We say no if')}</div></div>${line('Before we post one, we check')}${line('We thank the writer by')}`,
};
/** For lessons about the same stage of the film, so each one still has its own task. */
const FILM_TASKS: ReadonlyArray<[RegExp, Activity]> = [
  [/how we (built|made) it/i, built], [/\b(which|results?|won|works?)\b.*\badverts?|adverts?.*\b(which|results?|won|works?)\b/i, results], [/15.minute|epic/i, acts], [/\b(clips?|shots?)\b/i, shots], [/stories from other people/i, invite],
];
export const filmTask = (topic: string): Activity | null => FILM_TASKS.find(([words]) => words.test(topic))?.[1] ?? null;
/** A real program, written by hand first. `must` is what it has to do. */
const program = (title: string, ask: string, must: [string, string, string], kind: PuzzleKind = 'score'): Activity => ({
  kind, title, ask, words: `${ask} Write the code by hand, line by line, then write what it will print.`,
  body: `<div class="ac-must">${must.map((item) => `<span><i></i>${item}</span>`).join('')}</div><div class="ac-side ac-code"><ol>${times(10, () => '<li></li>').join('')}</ol><div>${box('What it will print')}${box('What could go wrong')}</div></div>`,
});
const own: Activity = {
  kind: 'story', title: 'Make something with it', ask: 'Use today’s lesson to make one small, useful thing. Plan it here first.',
  words: 'Use today’s lesson to plan one small, useful thing. Write what it is, who it is for and three steps. Then draw it.',
  body: `${line('I will make')}${line('It helps')}<div class="ac-side">${box('What it looks like', 'ac-tall')}<div>${times(4, (i) => line(`Step ${i + 1}`)).join('')}${line('I will test it by')}</div></div>`,
};

/** For a second or third lesson on the same idea, so no two lessons in a book have the same task. */
const MORE: readonly Activity[] = [
  own,
  { kind: 'choice', title: 'Be the tester', ask: 'Swap work with a partner. Try to break it, then help them fix it.', words: 'Look at a friend’s work. Write three things you tried, what happened and how to fix each one.',
    body: `${line('I tested the work of')}<table class="ac-shots ac-tests"><tbody><tr><th></th><th>I tried</th><th>It did</th><th>How to fix it</th></tr>${times(4, (i) => `<tr><th>${i + 1}</th><td></td><td></td><td></td></tr>`).join('')}</tbody></table>${line('The best part of their work')}${line('One idea I will borrow')}` },
  { kind: 'story', title: 'Be the teacher', ask: 'Teach today’s lesson to someone younger in two minutes. Plan it, then do it.', words: 'Plan a two-minute lesson for someone younger: what you will say first, one example and one question. Teach it, then write what they found hard.',
    body: `${line('I will teach')}<div class="ac-side">${box('My drawing or example', 'ac-tall')}<div>${line('First I say')}${line('Then I show')}${line('I ask them')}${line('They said')}</div></div>${line('What they found hard')}${line('Next time I will')}` },
  { kind: 'score', title: 'Make it bigger', ask: 'Take what you made before and add two new things to it. Plan them before you start.', words: 'Take something you made before. Write two new things you will add, who they help and the steps for each. Then draw the new version.',
    body: `<div class="ac-two"><div>${box('Before')}${line('It could')}${line('It could not')}</div><div>${box('After')}${line('New thing 1')}${line('New thing 2')}</div></div>${times(3, (i) => line(`Step ${i + 1}`)).join('')}${line('Who it helps now')}` },
];

const ACTIVITIES: Record<Idea, Activity> = {
  block: comic, talk: comic, direction: journey, move: journey, event: choice, count: pattern, repeat: pattern, score: trace, ownBlock: recipe, lights, chart, sorter: sort, model: sort,
  web: screen('Build a page on paper', 'Plan a page for a real shop, church or school. Show the heading, a picture and a link. Then write its first lines of code.', ['The page is for', 'The heading and the first link say', 'My first two lines of code']),
  page: screen('Plan a real website', 'Plan a website for a real shop or your school. Show the title, a picture, the menu and one button.', ['It is for', 'The menu says', 'When you tap the button']),
  app: screen('Plan a real app', 'Think of a small problem at home or school. Draw the first screen of an app that solves it.', ['The problem it solves', 'What the user types or taps', 'What the app shows and saves']),
  design: poster, prompt, picture, video, story, script, voice, edit, advert, judge,
  python: program('Write a program about you', 'Write a program that introduces you and your school.', ['saves your name', 'saves your class', 'prints a full sentence']),
  operators: program('Work out the change', 'Write a program for a shop. It works out the total and the change.', ['price and quantity', 'the total', 'the change from ₦5,000']),
  io: program('Make a welcome desk', 'Write a program that welcomes a visitor to your school.', ['asks for a name', 'asks for an age', 'prints both in one sentence']),
  choose: program('Pass or try again', 'Write a program that checks a score and gives advice.', ['asks for the score', 'says Pass from 50 up', 'says what to do below 50'], 'choice'),
  loops: program('Print a times table', 'Write a program that prints the 7 times table, one line at a time.', ['uses a loop', 'shows 7 × 1 to 7 × 12', 'each on its own line'], 'pattern'),
  functions: program('One tool, used three times', 'Write a function that adds a ₦200 delivery fee to any price. Use it for three orders.', ['has a clear name', 'gives the answer back', 'is used three times']),
  lists: program('Make a class register', 'Write a program that keeps the names of five friends.', ['starts a list', 'adds one more name', 'prints how many there are'], 'sort'),
  dictionary: program('Make a phone book', 'Write a program that finds a number when you type a name.', ['keeps three names', 'asks for a name', 'prints the number'], 'sort'),
  files: program('Keep a diary', 'Write a program that saves one line a day and never loses the old ones.', ['asks what happened', 'adds it to a file', 'prints the whole diary']),
  errors: program('A program that never crashes', 'Write a program that asks for an age and stays calm when someone types a word.', ['tries the number', 'catches the mistake', 'asks again kindly'], 'choice'),
  objects: program('Describe a phone', 'Write a class for a phone. Then make two different phones.', ['has a name and a price', 'can ring', 'makes two phones'], 'sort'),
  modules: program('Roll the dice', 'Write a dice game for two players.', ['imports random', 'rolls for both players', 'says who won']),
};

export const activityFor = (idea: Idea | null): Activity => (idea ? ACTIVITIES[idea] : own);
/** The first task this book has not used yet. A very long book starts the extra ones again. */
export function freshActivity(wanted: Activity, used: readonly Activity[]): Activity {
  if (!used.includes(wanted)) return wanted;
  const count = (item: Activity) => used.filter((other) => other === item).length;
  return MORE.reduce((best, item) => (count(item) < count(best) ? item : best));
}

export const ACTIVITY_STYLES = `
  .ac-fill { flex: 1; min-width: 12mm; border-bottom: 1.5px solid #000000; height: 6mm; }
  .ac-line { display: flex; align-items: flex-end; gap: 3mm; font-size: 11.5pt; min-height: 7.4mm; }
  .ac-box { flex: 1; min-height: 14mm; border: 2px dashed #777777; border-radius: 3mm; padding: 2mm 3mm; font-size: 11pt; } .ac-box.ac-tall { flex: 1.25; } .ac-box.ac-lines { border-style: solid; border-color: #000000; }
  .ac-comic { flex: 1; min-height: 42mm; display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; } .ac-comic > div { border: 2px solid #000000; border-radius: 2mm; display: flex; flex-direction: column; justify-content: space-between; align-items: flex-start; }
  .ac-comic span { background: #000000; color: #ffffff; font-weight: 700; font-size: 11pt; padding: 1mm 3mm; border-radius: 0 0 2mm 0; } .ac-comic em { align-self: stretch; display: flex; align-items: flex-end; gap: 2mm; font-style: normal; font-size: 10.5pt; padding: 0 3mm 2mm; } .ac-film { min-height: 22mm; }
  .ac-side { flex: 1; min-height: 0; display: flex; align-items: stretch; gap: 6mm; font-size: 11.5pt; } .ac-side > div:last-child { flex: 1; display: flex; flex-direction: column; justify-content: space-evenly; } .ac-side > svg { flex: none; align-self: center; } .ac-map { width: 84mm; } .ac-phone { height: 62mm; }
  .ac-go { display: flex; align-items: flex-end; gap: 2mm; }
  .ac-row { width: 100%; height: auto; }
  .ac-rules p { display: flex; align-items: flex-end; gap: 2mm; min-height: 9.5mm; font-size: 12pt !important; } .ac-rules { display: flex; flex-direction: column; }
  .ac-trace, .ac-shots { width: 100%; border-collapse: collapse; font-size: 12pt; } .ac-trace { flex: 1; } .ac-trace th { text-align: left; font-size: 11pt; border-bottom: 2px solid #000000; padding: 1mm 2mm; } .ac-trace td { border-bottom: 1px solid #777777; padding: 1mm 2mm; height: 8.6mm; width: 27%; } .ac-trace td:nth-child(2) { font-weight: 800; width: 20%; }
  .ac-num { display: inline-block; width: 18mm; height: 6.6mm; border: 2px solid #000000; border-radius: 2mm; vertical-align: middle; }
  .ac-shots th { width: 24mm; text-align: left; font-size: 10.5pt; } .ac-shots td { border: 1.5px solid #000000; height: 8mm; }
  .ac-tests { flex: 1; } .ac-tests tr:first-child { height: 7mm; } .ac-tests tr:first-child th { width: auto; padding-bottom: 1mm; vertical-align: bottom; } .ac-tests tr:not(:first-child) { height: 25%; } .ac-tests tr > th:first-child { width: 8mm; } .ac-script td:nth-child(2) { width: 22mm; } .ac-score { table-layout: fixed; } .ac-score th:nth-child(2) { width: 38%; }
  .ac-two > div > .ac-box { min-height: 24mm; margin-bottom: 1mm; }
  .ac-two { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; font-size: 11.5pt; } .ac-groups { flex: 1; } .ac-groups > div { display: flex; flex-direction: column; gap: 2mm; }
  .ac-four { flex: 1; min-height: 30mm; display: grid; grid-template-columns: 1fr 1fr; gap: 2.5mm; } .ac-four i { border: 2px dashed #777777; border-radius: 3mm; }
  .ac-chart { flex: 1; display: flex; flex-direction: column; justify-content: space-evenly; } .ac-chart p { display: flex; align-items: flex-end; gap: 1.6mm; } .ac-chart p > i:not(.ac-fill) { width: 11.5mm; height: 7.6mm; border: 2px solid #000000; border-radius: 1.5mm; flex: none; }
  .ac-boards { display: flex; justify-content: space-between; text-align: center; font-size: 11.5pt; } .ac-boards svg { width: 33mm; display: block; }
  .ac-must { display: flex; flex-wrap: wrap; gap: 1.5mm 7mm; font-size: 11.5pt; } .ac-must span { display: flex; align-items: center; gap: 2mm; } .ac-must i { width: 5mm; height: 5mm; border: 2px solid #000000; border-radius: 1mm; }
  .ac-code ol { flex: 1.7; margin: 0; padding: 1mm 3mm 3mm 11mm; border: 2px solid #000000; border-radius: 3mm; display: flex; flex-direction: column; font-family: Consolas, 'Courier New', monospace; font-size: 10.5pt; } .ac-code li { flex: 1; min-height: 5.3mm; border-bottom: 1px solid #999999; } .ac-code > div { gap: 3mm; }
`;
