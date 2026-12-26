/**
 * The Level 2 work, chosen by what the lesson is about.
 *
 * A coding lesson is led in four steps: see it work, change it, add to it, make it yours. Film,
 * design and planning lessons are not code, so they keep their own page and start from one good
 * example. Every page says what the learner will have at the end. The same activity is in the
 * activity book, on the practice sheet and in the teacher's lesson guide, and `words` is the
 * version for a home with no printer or smartphone.
 */
import { courseFamily, type Idea } from '@/lib/practice/code-questions';
import type { PlayLevel } from '@/lib/practice/steps';
import { codeLines, GUIDED, type Guided } from './guided';
import { PURPOSE, type Purpose } from './purpose';
import type { BookPage } from './book-page';
import type { PutRight } from './put-right';
import { esc, ruledLines } from './workbook-html';

/** The kind of warm-up question the phone practice asks. */
export type PuzzleKind = 'score' | 'pattern' | 'choice' | 'sort' | 'screen' | 'chart' | 'lights' | 'story';
export type Activity = {
  kind: PuzzleKind; title: string; ask: string; words: string; body: string;
  /** What the learner has at the end. */
  end: string;
  /** One good example, so nobody starts from an empty page. */
  see?: string;
  /** The same page with the answers in, for the teacher. */
  key?: string;
  guide?: Guided;
  /** For a second lesson on the same idea. */
  next?: Activity;
  /** A page written for this one lesson: its own poor work to put right and its own tests. Its words are plain text. */
  wrong?: PutRight; tests?: Array<[string, string]>;
} & Partial<Purpose>;

export const svg = (width: number, height: number, body: string, cls = '') =>
  `<svg class="${cls}" viewBox="0 0 ${width} ${height}" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const times = <T,>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));
const grid = (cols: number, rows: number, cell: (x: number, y: number) => string) => times(rows, (y) => times(cols, (x) => cell(x, y)).join('')).join('');
const fill = '<i class="ac-fill"></i>';
/** A labelled line, or a labelled box that grows, to write in. */
const line = (label: string) => `<div class="ac-line"><b>${label}</b>${fill}</div>`;
const box = (label: string, cls = '') => `<div class="ac-box ${cls}"><b>${label}</b></div>`;

/** Choices to circle, so nobody has to guess what to write. */
export const pickOne = (items: readonly string[]) => items.map((item) => `<b class="gd-pick">${item}</b>`).join(' ');
/** A table whose first row is done already, to copy the way it works. */
const table = (heads: readonly string[], example: readonly string[], rows: number, cells: readonly string[] = [], cls = '') =>
  `<table class="ac-shots ac-tests ${cls}"><tbody><tr><th></th>${heads.map((head) => `<th>${head}</th>`).join('')}</tr><tr class="ac-eg"><th>e.g.</th>${example.map((item) => `<td>${item}</td>`).join('')}</tr>${times(rows, (i) => `<tr><th>${i + 1}</th>${heads.map((_, at) => `<td>${cells[at] ?? ''}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

const shape = (kind: number, x: number) => [`<circle cx="${x}" cy="24" r="14"/>`, `<rect x="${x - 13}" y="11" width="26" height="26"/>`, `<path d="M${x} 9l15 28h-30z"/>`][kind];

const comic: Activity = {
  kind: 'story', title: 'Plan it like a comic', end: 'A story plan you can build without guessing.', see: 'First: the cat is hungry. Then: it finds a fish. At the end: it says “Yum!”', ask: 'Draw what happens in your project. Add speech bubbles. Under each box, write the block you will use.',
  words: 'Draw three boxes: First, Then, At the end. Draw what happens in each one. Write what each character says.',
  body: `<div class="ac-comic">${['First', 'Then', 'At the end'].map((label) => `<div><span>${label}</span><em>Block: ${fill}</em></div>`).join('')}</div>`,
};
const journey: Activity = {
  kind: 'pattern', title: 'Plan the journey', end: 'A map and steps that a friend can follow.', see: 'From the middle to a shop: right 3, up 2.', ask: 'The cat starts in the middle. Mark a school, a market and a home. Draw the way, then write the steps.',
  words: 'Draw a big cross and put a cat in the middle. Mark a school, a market and a home. Write the steps from one to the next: 3 right, 2 up.',
  body: `<div class="ac-side">${svg(300, 240, `${times(13, (i) => `<path d="M${6 + i * 24} 6v228" stroke="${i === 6 ? '#000000' : '#999999'}" stroke-width="${i === 6 ? 2.5 : 1}"/>`).join('')}${times(10, (i) => `<path d="M6 ${6 + i * 25.33}h288" stroke="#999999" stroke-width="1"/>`).join('')}<path d="M6 120h288" stroke-width="2.5"/><circle cx="150" cy="120" r="8" fill="#ffffff"/><circle cx="147" cy="118" r="1.4" fill="#000000"/><circle cx="153" cy="118" r="1.4" fill="#000000"/><path d="M146 122q4 4 8 0"/>`, 'ac-map')}
    <div>${['To the school', 'To the market', 'To the home'].map((label) => `<b>${label}</b><p class="ac-go">right / left ${fill} up / down ${fill}</p>`).join('')}<b>The hardest turn was</b>${ruledLines(1)}</div></div>`,
};
const pattern: Activity = {
  kind: 'pattern', title: 'Keep the pattern going', end: 'Your own pattern, written as a repeat.', see: 'circle, circle, star, circle, circle, star is: repeat 2 times: draw circle, circle, star.', ask: 'Draw the next shapes. Then make your own pattern and write it as a repeat.',
  words: 'Draw circle, square, circle, square. Draw the next four shapes. Make your own pattern, then write: repeat how many times, and what.',
  body: `${[[0, 1, 0, 1], [0, 1, 2, 0], [2, 2, 1, 2]].map((row) => svg(560, 48, row.map((kind, i) => shape(kind, 24 + i * 51)).join('') + times(7, (i) => `<rect x="${208 + i * 51}" y="4" width="40" height="40" rx="6" stroke-dasharray="4 4" stroke="#777777"/>`).join(''), 'ac-row')).join('')}
    ${box('My own pattern')}<div class="ac-line"><b>repeat</b>${fill}<b>times: draw</b>${fill}</div>`,
};
const choice: Activity = {
  kind: 'choice', title: 'Make the rules', end: 'Four rules a game could follow.', see: 'If the cat touches the fish then add 1 point else keep swimming.', ask: 'Computers follow rules like these. Finish them, then write rules for your own game.',
  words: 'Finish this: If it is raining, then I ... else I ... Then write two rules for your own game.',
  body: `<div class="ac-rules">${[['it is raining', '', ''], ['the answer is right', '', ''], ['the cat touches a thorn', '', ''], ['', '', '']].map(([when]) => `<p><b>If</b> ${when || fill} <b>then</b>${fill}<b>else</b>${fill}</p>`).join('')}</div>${box('Draw one of your rules working')}`,
};
const trace: Activity = {
  kind: 'score', title: 'You are the computer', end: 'The right score after every step.', see: 'The score is 3. Add 2. The new score is 5.', ask: 'The score starts at 0. Follow each line and write the new score. Then add two rules of your own.',
  words: 'The score starts at 0. Add 1, add 1, add 5, then take away 2. Write the score after each step. Then add two rules of your own.',
  body: `<table class="ac-trace"><thead><tr><th>What happens</th><th>Change</th><th>New score</th><th>Say why</th></tr></thead><tbody>${[['Catch a mango', 'add 1'], ['Catch another mango', 'add 1'], ['Find a star', 'add 5'], ['Touch a thorn', 'take away 2'], ['', ''], ['', '']]
    .map(([what, change]) => `<tr><td>${what}</td><td>${change}</td><td><span class="ac-num"></span></td><td></td></tr>`).join('')}</tbody></table>`,
};
const recipe: Activity = {
  kind: 'story', title: 'Teach the cat a new trick', end: 'A trick with a name, and a show that uses it.', see: 'define wave: 1 arm up, 2 wait, 3 arm down. Then: wave, walk, wave.', ask: 'Give your new block a name. Write its steps. Then use it three times in a little show.',
  words: 'Invent a trick for the cat and give it a name. Write its steps, 1 to 5. Then write a little show that uses the trick three times.',
  body: `<div class="ac-two"><div>${line('define')}${times(5, (i) => line(`${i + 1}`)).join('')}</div><div><b>My show</b>${times(5, (i) => line(`${i + 1}`)).join('')}</div></div>${box('Draw the trick')}`,
};
const lights: Activity = {
  kind: 'lights', title: 'Light up the board', end: 'Three pictures that move like a cartoon.', see: 'First a small heart, then a big heart, then the small one again.', ask: 'Colour the dots to make a picture that moves, like a cartoon. Say what makes each one show.',
  words: 'Draw a square of 5 by 5 dots, three times. Colour some to make a picture that moves. Write what makes each one light up.',
  body: `<div class="ac-boards">${['First', 'Then', 'Last'].map((label) => `<div>${svg(150, 150, `<rect x="3" y="3" width="144" height="144" rx="14"/>${grid(5, 5, (x, y) => `<circle cx="${27 + x * 24}" cy="${27 + y * 24}" r="8.5"/>`)}`)}<b>${label}</b></div>`).join('')}</div>${line('It starts when')}${line('It can help people by')}`,
};
const chart: Activity = {
  kind: 'chart', title: 'Ask, count, draw', end: 'A chart that answers your own question.', see: 'Rice: 6 boxes. Yam: 3 boxes. Beans: 1 box. Most people said rice.', ask: 'Ask ten people one question, such as their favourite food. Colour one box for each person.',
  words: 'Ask ten people for their favourite food. Draw one box for each person, in rows, to make a chart. Write what surprised you.',
  body: `${line('My question')}<div class="ac-chart">${times(5, () => `<p>${fill}${times(10, () => '<i></i>').join('')}</p>`).join('')}</div>${line('Most people said')}${line('I was surprised that')}`,
};
const sort: Activity = {
  kind: 'sort', title: 'Teach the computer', end: 'Two groups a computer could learn from.', see: 'Mangoes: one green, one yellow, one cut, one far away. All different, all mangoes.', ask: 'Pick two groups, such as mangoes and oranges. Draw four examples of each, all a little different.',
  words: 'Pick two groups, such as mangoes and oranges. Draw four examples of each. Then draw one that could trick a computer, and say why.',
  body: `<div class="ac-two ac-groups">${times(2, () => `<div>${line('Group')}<div class="ac-four"><i></i><i></i><i></i><i></i></div></div>`).join('')}</div>${line('A picture that could trick it')}${line('How I would fix that')}`,
};
const screen = (title: string, end: string, see: string, ask: string, labels: [string, string, string]): Activity => ({
  kind: 'screen', title, end, see, ask, words: `Draw a phone screen. ${ask}`,
  body: `<div class="ac-side">${svg(130, 215, '<rect x="4" y="4" width="122" height="207" rx="14"/><path d="M52 13h26"/><rect x="12" y="22" width="106" height="168"/><circle cx="65" cy="200" r="5"/>', 'ac-phone')}<div>${labels.map((label) => `<b>${label}</b>${ruledLines(2)}`).join('')}</div></div>`,
});
const poster: Activity = {
  kind: 'screen', title: 'Design a real poster', end: 'A poster you can put on a wall.', see: 'Big heading: Science Fair. One picture: a robot. Then: Friday, 10 am, school hall.', ask: 'Make a poster for something at your school. Use one big heading, one picture and only two colours.',
  words: 'Draw a poster for something at your school: one big heading, one picture, the day and the place. Ask someone what they saw first.',
  body: `<div class="ac-side">${box('My poster', 'ac-tall')}<div><b>It is for</b>${ruledLines(1)}<b>What people must see first</b>${ruledLines(1)}<b>Day, time and place</b>${ruledLines(1)}<b>What a friend saw first</b>${ruledLines(1)}</div></div>`,
};
/** The same steps as "Build with AI" in the Playground, for a lesson with no computer. */
const withAI: Activity = {
  kind: 'choice', title: 'Ask AI, then check it', end: 'Code from AI that you have read, checked and changed.', see: 'I want a times table page. It is for Basic 3. It must have big numbers and a button.', ask: 'AI can write code, but it makes mistakes. Say what you want, read what it wrote, then change it.',
  words: 'Write what you want AI to make, who it is for and three things it must do. Then write how you will check it and one thing you will change yourself.',
  body: `${line('I want')}${line('It is for')}${line('It must')}${line('and')}<div class="ac-side">${box('Draw how it should look', 'ac-tall')}<div>${line('Copy one line AI wrote')}${line('It tells the computer to')}<p>Tick what you checked:</p><p>▢ I ran it &nbsp; ▢ I typed 0 &nbsp; ▢ I typed nothing &nbsp; ▢ I read every word</p>${line('I changed')}${line('to')}</div></div>`,
};
const picture: Activity = {
  kind: 'screen', title: 'Direct your own picture', end: 'A prompt that makes the picture in your head.', see: 'A girl in a blue uniform, in a Benin market, cartoon style, warm evening colours.', ask: 'Draw the picture in your head first. Then write the prompt that would make it.',
  words: 'Draw a picture you would like AI to make. Then write the prompt: who or what, the place, the style and the colours.',
  body: `<div class="ac-side">${box('The picture in my head', 'ac-tall')}<div><b>Who or what</b>${ruledLines(1)}<b>The place</b>${ruledLines(1)}<b>Style and colours</b>${ruledLines(1)}<b>My full prompt</b>${ruledLines(2)}</div></div>${line('I will tell people it was made with AI by writing')}`,
};
const video: Activity = {
  kind: 'story', title: 'Be the film director', end: 'A three-scene plan, ready to film.', see: 'Scene 1: the school gate, early morning. The camera moves in slowly. We hear birds.', ask: 'Plan a short video about your school or street. Draw each scene and say what the camera does.',
  words: 'Plan a short video about your school or street. Draw three scenes. For each, write what happens, what the camera does and the sound. Then write the prompt for scene 1.',
  body: `<div class="ac-comic ac-film">${times(3, (i) => `<div><span>Scene ${i + 1}</span></div>`).join('')}</div><table class="ac-shots"><tbody>${['What happens', 'Camera, sound'].map((label) => `<tr><th>${label}</th><td></td><td></td><td></td></tr>`).join('')}</tbody></table><div class="ac-box ac-lines"><b>My prompt for scene 1</b>${ruledLines(1)}</div>`,
};
const story: Activity = {
  kind: 'story', title: 'Find a story worth filming', end: 'One story your whole team can tell.', see: 'It is about Efe. She wants to win the fair. But the problem is her robot is missing.', ask: 'Fill in each part with your team. If nobody wants to know what happens next, change the problem.',
  words: 'Plan a story: who it is about, where, what goes wrong and how it ends. Tell it in one minute and ask what the listener wants to know next.',
  body: `${line('It is about')}${line('They want')}${line('But the problem is')}${line('In the end')}<div class="ac-side">${box('Our main character', 'ac-tall')}<div>${['Director', 'Writer', 'Prompt maker', 'Voice', 'Editor'].map(line).join('')}</div></div>`,
};
const script: Activity = {
  kind: 'story', title: 'Write one minute of the script', end: 'One minute of script that others can act.', ask: 'You own one minute of the film. Write who speaks, what they say and what we see. One minute is about 120 words.',
  words: 'Write one minute of a script, about 120 words. For each line, write who speaks, what they say and what we see.',
  body: `${table(['Who speaks', 'What they say', 'What we see'], ['Efe', '“Who moved my robot?”', 'An empty table and wet footprints'], 5, [], 'ac-script')}${line('Read it aloud with a clock. How many seconds did it take?')}`,
};
const voice: Activity = {
  kind: 'choice', title: 'Direct the voices', end: 'Four lines, recorded the way you want them.', ask: 'Choose four lines from your script. Mark how each one should sound, then record it.',
  words: 'Choose four lines from your script. Beside each one, write how it should sound: loud, slow, scared or happy. Read them aloud to someone.',
  body: `${table(['Copy the line here', 'Circle how to say it', 'Circle what the picture does'], ['“It is gone.”', 'quiet, slow', 'moves in'], 4, ['', pickOne(['slow', 'fast', 'quiet', 'loud']), pickOne(['moves in', 'moves out', 'stays still'])])}<p>Before you record, tick each one: ▢ fan off &nbsp; ▢ door closed &nbsp; ▢ read it aloud three times</p>${line('The room we will record in')}`,
};
const edit: Activity = {
  kind: 'score', title: 'Cut it like an editor', end: 'A list of fixes, each with its time.', ask: 'Watch the film with a pen in your hand. Write what to fix and the exact time.',
  words: 'Watch a short video. Write four things you would change, the time of each one and why.',
  body: `${table(['Time', 'Circle what is wrong', 'What to do'], ['0:42', 'too long', 'Cut it from 6 seconds to 2'], 4, ['', pickOne(['too long', 'too quiet', 'wrong picture', 'spelling'])], 'ac-edit')}${line('How long was the film before?')}${line('How long is it now?')}`,
};
const built: Activity = {
  kind: 'story', title: 'Star in “How we built it”', end: 'A plan for a short, true video about your work.', see: 'The hard part: AI gave the girl a new face in every scene. We kept the same words each time.', ask: 'Use your real photos and videos from class. Plan 30 to 60 seconds that show people how you did it.',
  words: 'Plan a short video about how you made something. Draw three pictures: the start, the hard part and the finished work. Write what you say in each.',
  body: `<div class="ac-comic">${['We started', 'The hard part', 'We did it'].map((label) => `<div><span>${label}</span></div>`).join('')}</div>${line('One thing AI got wrong was')}${line('How we fixed it')}${line('I will say')}${line('Parents who agreed that we may show faces')}`,
};
const advert: Activity = {
  kind: 'screen', title: 'Make two adverts and test them', end: 'Two adverts, and proof of which one works.', see: 'A: “Who took the robot?” B: “Our class made a film.” 7 out of 10 chose A.', ask: 'Same film, two different first lines. Show both to ten people and count who wants to watch.',
  words: 'Write two adverts for the same thing, each with a different first line. Show both to ten people. Count how many choose each one.',
  body: `<div class="ac-two"><div>${box('Advert A')}${line('First line')}${line('It says')}${line('Now do this')}${line('Chose it, out of 10')}</div><div>${box('Advert B')}${line('First line')}${line('It says')}${line('Now do this')}${line('Chose it, out of 10')}</div></div>${line('It is for people who')}${line('The better one is, because')}`,
};
const results: Activity = {
  kind: 'chart', title: 'Which advert won?', end: 'The winning advert, proved with numbers.', ask: 'Ask your teacher for the numbers. Work out how many opened the film for every 100 people who saw the advert.',
  words: 'Advert A: 200 people saw it and 10 opened it. Advert B: 100 saw it and 12 opened it. Which is better for every 100 people? Say why.',
  body: `${table(['How many saw it', 'How many opened it', 'Opened ÷ saw × 100'], ['50', '5', '5 ÷ 50 × 100 = 10'], 0).replace('</tbody>', ['A', 'B'].map((name) => `<tr><th>${name}</th><td></td><td></td><td></td></tr>`).join('') + '</tbody>')}<div class="ac-box ac-lines"><b>Do the sum here</b>${ruledLines(2)}</div>${line('The bigger answer is advert')}${line('Its first line was')}${line('Next time our first line will be')}`,
};
const judge: Activity = {
  kind: 'chart', title: 'Be a fair judge', end: 'Fair scores, and one note that helps.', ask: 'Score each film out of 10 for each part. Judge the work, not your friends.',
  words: 'Watch two short videos. Score each one out of 10 for story, pictures, sound and editing. Add the scores and write one kind, useful note.',
  body: `<p>10 is excellent, 5 is good enough, 1 needs a lot of work.</p>${table(['Film', 'Story', 'Pictures', 'Sound', 'Editing', 'Total'], ['Lost Robot', '8', '7', '5', '7', '27'], 4, [], 'ac-score')}${line('The film with the most points is')}${line('The part we liked best is when')}${line('Tell the team one thing to change. Change')}`,
};
const acts: Activity = {
  kind: 'story', title: 'Build the 15-minute film', end: 'Three parts that make people stay.', see: 'Part 1 ends when the lights go off. The question: who is in the lab?', ask: 'Three parts, five minutes each. End parts 1 and 2 with something that makes people stay.',
  words: 'Plan a long story in three parts. For each, write what happens and the question it leaves in our minds.',
  body: `<div class="ac-comic">${['Part 1', 'Part 2', 'Part 3'].map((label) => `<div><span>${label}</span></div>`).join('')}</div>${line('Part 1 ends with this question')}${line('Part 2 ends with this question')}${line('Part 3 answers them by')}${line('Our team makes the part where')}`,
};
const shots: Activity = {
  kind: 'choice', title: 'Spend your clips well', end: 'A plan for all ten clips.', ask: 'Your team has 10 AI clips. Use them for moments that must move. Use still pictures for the rest.',
  words: 'You have 10 video clips for a whole film. List the moments that must move and the moments a picture can show.',
  body: `${table(['What happens', 'Circle one', 'Who, where and what they do'], ['The robot falls', 'clip', 'A small silver robot, in the school lab, falls and sparks'], 5, ['', pickOne(['clip', 'picture'])], 'ac-clips')}${line('Our main character always looks like this')}${line('Count the clips you circled. 10 take away that number is')}`,
};
const invite: Activity = {
  kind: 'screen', title: 'Invite other people’s stories', end: 'A safe invitation for your website.', see: 'We want stories about kind neighbours. Send them to our teacher. Do not send photos of children.', ask: 'Plan the part of your website that asks for stories. Make it safe and easy.',
  words: 'Write a short invitation that asks people for a story. Then write three rules that keep people safe.',
  body: `<div class="ac-side">${box('How it looks on the page', 'ac-tall')}<div>${line('We want stories about')}${line('The adult who gets them')}${line('We never ask for')}${line('We say no if')}</div></div>${line('Before we post one, we check')}${line('We thank the writer by')}`,
};
/** For lessons about the same stage of the film, so each one still has its own task. */
const FILM_TASKS: ReadonlyArray<[RegExp, Activity]> = [
  [/how we (built|made) it/i, built], [/\bstoryboards?\b|\b(every|each|our) scenes?\b/i, video], [/\b(which|results?|won|works?)\b.*\badverts?|adverts?.*\b(which|results?|won|works?)\b/i, results], [/15.minute|epic/i, acts], [/\b(clips?|shots?)\b/i, shots], [/stories from other people/i, invite],
];
/** Lessons about building with AI, in any course. */
export const aiTask = (topic: string): Activity | null => (/\bvibe cod|\b(?:build|code|coding|program(?:ming)?)\b.*\bwith ai\b|\basking ai for help\b/i.test(topic) ? withAI : null);
export const filmTask = (topic: string): Activity | null => FILM_TASKS.find(([words]) => words.test(topic))?.[1] ?? null;
/** For a lesson with no page of its own: today's class work again, led in the same four steps. */
const own: Activity = {
  kind: 'story', title: 'Do it again, then make it yours', end: 'Today’s class work, with something new that is only yours.', see: 'I changed the picture from a cat to my dog. I added a sound when you tap it.', ask: 'Start from what you made in class today.',
  words: 'Do today’s class work again. Change one thing. Add one new thing. Then show someone and write what they said.',
  body: `${line('1. In class I made')}${line('2. I changed this')}${line('to this')}<p>3. Add one. Circle it: <b>a picture</b> · <b>a sound</b> · <b>a question</b> · <b>one more step</b></p>${line('I added')}${box('Draw it with the new part')}${line('4. I showed it to')}`,
};

const BLANK = '<u class="gd-gap"></u>';
/** Code as it is printed. `____` is a place to write. */
const code = (text: string) => `<pre>${esc(text).replace(/____/g, BLANK)}</pre>`;
const answer = (text: string) => `<span class="gd-key">${esc(text)}</span>`;

/** Four steps on one page. Nothing starts from an empty page, and the last step is the learner's own. */
function guidedBody(g: Guided, key: boolean): string {
  return `<div class="gd"><div>
      <b>1. See it work</b><p>${esc(g.start)}</p>${code(g.code)}<p class="gd-out"><b>It shows:</b> ${esc(g.shows).replace(/\n/g, '<br>')}</p>
      <b>2. Change it</b><p>${esc(g.change[0])}</p>${key ? answer(g.change[1]) : line('Now it shows')}
      <p class="gd-help"><b>Stuck?</b> ${esc(g.stuck)}</p></div><div>
      <b>3. Add to it</b><p>${esc(g.add[0])}</p>${key ? `<div class="gd-key">${code(g.add[2])}</div>` : code(g.add[1])}
      <b>4. Make it yours</b><p>Circle one: ${g.yours.choices.map((item) => `<b class="gd-pick">${esc(item)}</b>`).join(' ')}</p>${key ? `<div class="gd-key"><p>For example:</p>${code(g.yours.sample)}</div>` : code(g.yours.frame)}</div></div>`;
}

/** Always the same mixed order, and never the right one. */
export function mixed(lines: readonly string[]): number[] {
  const step = [3, 5, 2, 1].find((n) => n < lines.length && lines.length % n !== 0) ?? 1;
  return lines.map((_, i) => ((i + 1) * step + 1) % lines.length);
}
function orderBody(next: NonNullable<Guided['next']>, key: boolean): string {
  return `<div class="gd"><div>
      <b>1. Number the lines from 1 to ${next.lines.length}</b>
      <div class="gd-mix">${mixed(next.lines).map((at) => `<div><i>${key ? at + 1 : ''}</i><pre>${esc(next.lines[at])}</pre></div>`).join('')}</div>
      <p class="gd-out"><b>It must show:</b> ${esc(next.shows).replace(/\n/g, '<br>')}</p></div><div>
      <b>2. Write it in order, then run it</b>${key ? `<div class="gd-key">${code(next.lines.join('\n'))}<p>Another order is right if it shows the same.</p></div>` : `<div class="gd-write">${times(next.lines.length, () => '<i></i>').join('')}</div>`}
      <b>3. Make it yours</b><p>${esc(next.mine)}</p>${line('I changed')}${line('Now it shows')}</div></div>`;
}

const guidedActivity = (kind: PuzzleKind, g: Guided): Activity => ({
  kind, title: g.title, end: g.end, ask: '', guide: g, body: guidedBody(g, false), key: guidedBody(g, true),
  words: `Copy this:\n${g.code}\nIt shows: ${g.shows.replace(/\n/g, ', ')}\n1. ${g.change[0]} Write what it shows now.\n2. Now make your own. Choose one: ${g.yours.choices.join(', ')}.`,
  ...(g.next && { next: {
    kind, title: g.next.title, end: /^It /.test(g.next.goal) ? `A program that ${g.next.goal.slice(3)}` : `A program where ${g.next.goal[0].toLowerCase()}${g.next.goal.slice(1)}`, ask: '', guide: g, body: orderBody(g.next, false), key: orderBody(g.next, true),
    words: `These lines are mixed up. Write them in the right order:\n${mixed(g.next.lines).map((at) => g.next!.lines[at].trim()).join('\n')}\nThey must show: ${g.next.shows.replace(/\n/g, ', ')}\nThen make it yours. ${g.next.mine}`,
  } }),
});

const yesNo = (question: string) => `<div class="ac-line"><b>${question}</b><i class="ac-dots"></i>${pickOne(['yes', 'no'])}</div>`;
/** A page written for one lesson, drawn with the same lines and boxes as the others. */
export function writtenActivity(page: BookPage): Activity {
  const draw = (key: boolean) => `<div class="ac-steps">${page.steps.map((step, at) => {
    const answer = key && step.answer ? `<span class="gd-key">${esc(step.answer)}</span>` : '';
    const under = step.write === 'circle' ? `<p>${pickOne(step.choices.map(esc))} ${answer}</p>`
      : step.write === 'draw' ? `<div class="ac-box">${answer}</div>`
      : step.write === 'do' ? answer
      : answer ? `<p>${answer}</p>` : '<i class="ac-fill"></i>'.repeat(step.write === 'lines' ? 2 : 1);
    return `<div class="ac-step st-${step.write}"><p><b>${at + 1}.</b> ${esc(step.say)}${step.write === 'do' ? ' <b>▢ done</b>' : ''}</p>${under}</div>`;
  }).join('')}</div>`;
  return { kind: 'choice', title: page.title, end: page.end, why: page.why, use: page.use, see: page.see, ask: page.ask, words: page.words, wrong: page.wrong, tests: page.tests, body: draw(false), key: draw(true) };
}

/** For a third lesson on one coding idea. Each step says exactly what to do. */
const MORE: readonly Activity[] = [
  { kind: 'choice', title: 'Check a friend’s work', end: 'A friend’s program that works better because of you.', see: 'I typed 0 and it said “Pay 0 naira”. We changed it to ask again.', ask: 'Sit at your partner’s computer. Do each check, then circle yes or no.',
    words: 'Ask someone to use what you made. Do not help them. Write yes or no: Did it start? Did they know what to do? Did it work when they typed nothing? Is every word spelled right? Fix one “no”.',
    body: `${line('I am checking the work of')}${yesNo('1. Start it. Does it start with no error?')}${yesNo('2. Say nothing. Do you know what to do?')}${yesNo('3. Type nothing and press Enter. Does it still work?')}${yesNo('4. Type a very big number or a long name. Does it still work?')}${yesNo('5. Read all the words. Is the spelling right?')}<p><b>Choose one “no”. Fix it together.</b></p>${line('The line was')}${line('We changed it to')}${yesNo('Start it again. Is it fixed?')}` },
  { kind: 'score', title: 'Add two new things', end: 'Your own earlier work with two new parts.', see: 'I opened my snack shop. I added a question: How many? I added a thank you at the end.', ask: 'Open something you made in an earlier lesson. Add one thing, run it, then add the next.',
    words: 'Open something you made before. Add one more question and one more line that thanks the person. Write the two new lines.',
    body: `${line('I opened my')}${['First', 'Second'].map((label) => `<p><b>${label} new thing.</b> Circle one: ${pickOne(['one more question', 'a total', 'a thank you', 'a sound or picture'])}</p>${line('I put it after the line')}${line('The new line is')}${line('Now it shows')}`).join('')}${line('I like this version more because it')}` },
  { kind: 'story', title: 'Teach it to one person', end: 'One person who can now do what you learned today.', see: 'I taught my sister to make the cat move. She forgot the flag block first.', ask: 'Find someone who was not in this class. Do these three steps with them.',
    words: 'Teach today’s lesson to one person at home. First you do it while they watch. Then do it together. Then they do it alone. Write what they found hard.',
    body: `${line('I will teach')}<p><b>1.</b> Say “Watch me.” Do it once, slowly. ▢ done</p><p><b>2.</b> Say “Let us do it together.” They type, you tell them. ▢ done</p><p><b>3.</b> Say “Now you.” Keep your hands behind your back. ▢ done</p><p>What did they get wrong first? Circle one: ${pickOne(['the order', 'the spelling', 'a missing part', 'nothing'])}</p>${line('I helped them by saying')}${box('Draw what they made')}` },
];

const PLANS: Partial<Record<Idea, Activity>> = {
  block: comic, talk: comic, direction: journey, move: journey, event: choice, count: pattern, repeat: pattern, score: trace, ownBlock: recipe, lights, chart, sorter: sort, model: sort,
  web: screen('Build a page on paper', 'The plan and first words of a page.', 'For: Mama Tee Foods. Heading: Hot rice every day. First link: See the menu.', 'Plan a page for a real shop, church or school.', ['The page is for', 'The heading says', 'The first link says']),
  page: screen('Plan a real website', 'A plan someone else could build from.', 'For: Hope School. Menu: Home, Classes, Contact. The button opens WhatsApp.', 'Plan a website for a real shop or your school. Draw the title, a picture, the menu and one button.', ['It is for', 'The menu says', 'When you tap the button']),
  app: screen('Plan a real app', 'The first screen of an app that solves a real problem.', 'Problem: we forget homework. You type the subject and the day. It shows what is due.', 'Think of a small problem at home or school. Draw the first screen of an app that solves it.', ['The problem it solves', 'What the user types or taps', 'What the app shows and saves']),
  design: poster, picture, video, story, script, voice, edit, advert, judge,
};
const KINDS: Partial<Record<Idea, PuzzleKind>> = { choose: 'choice', loops: 'pattern', lists: 'sort', dictionary: 'sort', errors: 'choice', objects: 'sort', prompt: 'choice' };
const withPurpose = (idea: Idea, activity: Activity): Activity => ({ ...activity, ...PURPOSE[idea], ...(activity.next && { next: { ...activity.next, ...PURPOSE[idea] } }) });
const both = (Object.keys(PURPOSE) as Idea[]).map((idea) => {
  const plan = PLANS[idea], guide = GUIDED[idea];
  return [idea, { plan: plan && withPurpose(idea, plan), led: guide && withPurpose(idea, guidedActivity(KINDS[idea] ?? plan?.kind ?? 'score', guide)) }] as const;
});
const BY_IDEA = Object.fromEntries(both) as Partial<Record<Idea, { plan?: Activity; led?: Activity }>>;

/** A page or an app is planned on paper unless the lesson is about writing its code. Basic 1 does not write code. */
export function activityFor(idea: Idea | null, level: PlayLevel = 'middle', lesson: { topic: string; course?: string } = { topic: '' }): Activity {
  const { plan, led } = (idea && BY_IDEA[idea]) || {};
  const writes = level !== 'first' && ((idea !== 'page' && idea !== 'app') || courseFamily(lesson.course) === 'web' || /\b(html|css|javascript|code|coding)\b/i.test(lesson.topic));
  return (writes ? led : null) ?? plan ?? own;
}
/** Pages for learners who do not write code yet. Each is a different thing to do. */
const PICTURES = [comic, pattern, journey, choice, trace, recipe];
/**
 * A second lesson on one coding idea goes further, and does not repeat. A film, design or planning page
 * is a working tool, like a storyboard, so the next lesson uses it again for its new scene or page.
 */
export function freshActivity(wanted: Activity, used: readonly Activity[]): Activity {
  const count = (item: Activity) => used.filter((other) => other.title === item.title).length;
  if (!count(wanted)) return wanted;
  if (wanted.next && !count(wanted.next)) return wanted.next;
  const others = wanted.guide ? MORE : PICTURES.some((item) => item.title === wanted.title) ? PICTURES : null;
  if (!others) return wanted;
  const next = others.reduce((best, item) => (count(item) < count(best) ? item : best));
  return { ...next, why: wanted.why, use: wanted.use };
}

export const ACTIVITY_STYLES = `
  .ac-steps { flex: 1; display: flex; flex-direction: column; justify-content: space-between; gap: 1.2mm; font-size: 11.5pt; } .ac-step { display: flex; flex-direction: column; gap: 1mm; } .ac-step .ac-fill { flex: none; width: 100%; height: 7mm; } .st-draw { flex: 1; } .st-draw .ac-box { margin-top: 1mm; min-height: 20mm; }
  .ac-dots { flex: 1; border-bottom: 1px dotted #999999; height: 4mm; } .ac-eg td, .ac-eg th { background: #eeeeee; font-size: 10.5pt; padding: .8mm 2mm; } .ac-tests tr.ac-eg { height: auto !important; } .ac-tests td { padding: 0 1.5mm; font-size: 10.5pt; line-height: 1.7; } .ac-edit td:nth-child(2) { width: 22mm; } .ac-clips td:nth-child(3) { width: 34mm; }
  .ac-see { font-size: 11pt; line-height: 1.35; background: #eeeeee; border-radius: 3mm; padding: 1.4mm 3mm; }
  .gd { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 7mm; min-height: 0; font-size: 11.5pt; } .gd > div { display: flex; flex-direction: column; gap: 1.1mm; min-width: 0; } .m-body .gd p { font-size: 11pt; line-height: 1.3; } .m-body .gd p:has(.gd-pick) { line-height: 1.6; }
  .gd pre { margin: 0; font-family: Consolas, 'Courier New', monospace; font-size: 10pt; line-height: 1.4; white-space: pre-wrap; border: 1.5px solid #000000; border-radius: 2.5mm; padding: 1.4mm 2.5mm; } .gd-gap { display: inline-block; width: 21mm; height: 5.4mm; border-bottom: 1.5px solid #000000; text-decoration: none; vertical-align: baseline; }
  .gd-help { margin-top: auto !important; border-top: 1px dashed #777777; } .gd-pick { white-space: nowrap; border: 1px dashed #777777; border-radius: 3mm; padding: 0 1.6mm; font-weight: 600; } .gd-key { font-weight: 700; } .gd-key pre { border-style: dashed; background: #eeeeee; }
  .gd-mix > div { display: flex; align-items: center; gap: 2mm; margin-top: 1mm; } .gd-mix i { width: 8mm; height: 7mm; flex: none; border: 1.5px solid #000000; border-radius: 1.5mm; font-style: normal; font-weight: 800; text-align: center; } .gd-mix pre { flex: 1; border: 0; border-bottom: 1px solid #999999; border-radius: 0; padding: .6mm 1mm; } .gd-write { flex: 1; display: flex; flex-direction: column; } .gd-write i { flex: 1; min-height: 6mm; border-bottom: 1px solid #777777; }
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
`;
