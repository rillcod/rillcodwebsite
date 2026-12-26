/**
 * The home practice game: five questions, three big answers, read aloud.
 *
 * It is written by rules, not by AI, so it is free, works the same every time and the answer is
 * always right. The first question plays with the week's idea. The other four climb one path:
 * read the code, find the right piece, then, from Basic 2, fill the gap.
 */
import type { PuzzleKind } from '@/lib/workbook/activities';
import { ask, between, numbers, seeded, shuffle, type Maker, type Round } from './ask';
import { baseIdea, fromPoints, ideaFor, IDEAS, ownQuestions, type Lesson } from './code-questions';
import type { Path, PlayLevel, Step } from './steps';

export type { Round } from './ask';
export const ROUNDS = 5;
type PuzzleLevel = 'young' | 'middle' | 'older';

/** Questions written by hand: what is said, what is shown, the right answer, two wrong ones. */
type Written = readonly [string, string, string, string, string];
const written = (list: readonly Written[]): Maker[] => list.map(([say, show, right, a, b]) => (r) => ask(r, say, show, right, [a, b]));

const FRUIT = ['🥭', '🍎', '🍌', '🍊', '🍍'];
const PATTERN = ['🔴', '🟦', '⭐', '🟢', '🔶'];

const countThem: Maker = (r) => { const n = between(r, 2, 6); return numbers(r, 'How many do you see? Tap the number.', FRUIT[between(r, 0, 4)].repeat(n), n); };
const addScore: Maker = (r) => { const a = between(r, 2, 9), b = between(r, 1, 5); return numbers(r, `Your score is ${a}. You win ${b} more. What is your score now?`, `⭐ ${a}  +  ${b}`, a + b); };
const loseScore: Maker = (r) => { const a = between(r, 5, 12), b = between(r, 1, 4); return numbers(r, `Your score is ${a}. You lose ${b}. What is your score now?`, `⭐ ${a}  −  ${b}`, a - b); };
const traceScore: Maker = (r) => { const a = between(r, 2, 6), b = between(r, 1, 5), c = between(r, 2, 3); return numbers(r, 'Follow the code. What is the score at the end?', `score = ${a}\nscore = score + ${b}\nscore = score * ${c}`, (a + b) * c); };
const nextIn = (unit: readonly number[]): Maker => (r) => {
  const set = shuffle(r, PATTERN);
  const shown = Array.from({ length: unit.length * 2 }, (_, i) => set[unit[i % unit.length]]);
  // Stop part of the way through the pattern, so the answer is not always the first shape.
  const cut = between(r, 0, unit.length - 1);
  const full = [...shown, ...shown].slice(0, unit.length * 2 + cut);
  return ask(r, 'What comes next?', `${full.join(' ')} ❓`, set[unit[cut]], [...set.slice(0, 3).filter((item) => item !== set[unit[cut]]), set[3]]);
};
const loopCount: Maker = (r) => { const n = between(r, 3, 7); return numbers(r, 'How many stars will this print?', `for i in range(${n}):\n    print("⭐")`, n); };
const loopSum: Maker = (r) => { const n = between(r, 2, 5), k = between(r, 2, 4); return numbers(r, 'What is the total at the end?', `total = 0\nfor i in range(${n}):\n    total = total + ${k}`, n * k); };
const ifScore: Maker = (r) => { const need = between(r, 5, 10), have = need + between(r, -3, 3); return ask(r, `If your score is ${need} or more, you win. Your score is ${have}. What happens?`, `⭐ ${have}`, have >= need ? 'You win 🏆' : 'Play on 🎮', ['You win 🏆', 'Play on 🎮', 'The game breaks 💥']); };
const ifCode: Maker = (r) => { const need = between(r, 5, 10), have = need + between(r, -2, 2); return ask(r, 'What will this print?', `age = ${have}\nif age >= ${need}:\n    print("Yes")\nelse:\n    print("No")`, have >= need ? 'Yes' : 'No', ['Yes', 'No', 'Nothing']); };
const mostOf: Maker = (r) => { const set = shuffle(r, FRUIT).slice(0, 3), sizes = shuffle(r, [2, 4, 6]); return ask(r, 'Which one has the most?', set.map((item, i) => item.repeat(sizes[i])).join('\n'), set[sizes.indexOf(6)], set); };
const leastOf: Maker = (r) => { const set = shuffle(r, FRUIT).slice(0, 3), sizes = shuffle(r, [1, 3, 5]); return ask(r, 'Which one has the least?', set.map((item, i) => item.repeat(sizes[i])).join('\n'), set[sizes.indexOf(1)], set); };
const howManyMore: Maker = (r) => { const [a, b] = shuffle(r, FRUIT), n = between(r, 4, 7), m = between(r, 1, 3); return numbers(r, `How many more ${a} than ${b}?`, `${a.repeat(n)}\n${b.repeat(m)}`, n - m); };
const average: Maker = (r) => { const m = between(r, 4, 9), d = between(r, 1, 3); return numbers(r, 'What is the average of these three numbers?', `${m - d},  ${m},  ${m + d}`, m); };
const lightsMatch = (size: number): Maker => (r) => {
  const cells = Array.from({ length: size * size }, () => r() < 0.45);
  const draw = (list: boolean[]) => Array.from({ length: size }, (_, y) => list.slice(y * size, (y + 1) * size).map((on) => (on ? '🟨' : '⬛')).join('')).join('\n');
  const [a, b] = shuffle(r, cells.map((_, i) => i));
  const flip = (at: number) => cells.map((on, i) => (i === at ? !on : on));
  return ask(r, 'Look at the lights. Tap the one that is the same.', draw(cells), draw(cells), [draw(flip(a)), draw(flip(b))]);
};

const Q: Record<PuzzleKind, Record<PuzzleLevel, Maker[]>> = {
  score: { young: [countThem], middle: [addScore, loseScore], older: [traceScore] },
  pattern: { young: [nextIn([0, 1])], middle: [nextIn([0, 1, 2]), nextIn([0, 0, 1])], older: [loopCount, loopSum] },
  chart: { young: [mostOf, leastOf], middle: [howManyMore, mostOf], older: [average, howManyMore] },
  lights: { young: [lightsMatch(3)], middle: [lightsMatch(4)], older: [lightsMatch(5)] },
  choice: {
    young: written([
      ['It is raining. What do you take?', '🌧️', '☂️', '🕶️', '⚽'], ['The light is red. What do the cars do?', '🚦', '🛑', '🏎️', '🎈'],
      ['You are hungry. What do you need?', '😋', '🍚', '👟', '🎩'], ['It is dark. What do you use?', '🌙', '🔦', '🥄', '🧢'],
      ['Your hands are dirty. What do you use?', '✋', '🧼', '📺', '🍭'], ['It is time to sleep. Where do you go?', '😴', '🛏️', '🏫', '🚌'],
    ]),
    middle: [ifScore], older: [ifCode],
  },
  sort: {
    young: written([
      ['Which one is not a fruit?', '🍎 🍌 🚗', '🚗', '🍎', '🍌'], ['Which one is not an animal?', '🐶 🐱 👟', '👟', '🐶', '🐱'],
      ['Which one can fly?', '🐦 🐟 🐢', '🐦', '🐟', '🐢'], ['Which one do you wear?', '👕 🍞 🪑', '👕', '🍞', '🪑'],
      ['Which one goes with the cats?', '🐱 🐈 ❓', '😺', '🚲', '🍊'], ['Which one is not a shape?', '🔺 🟦 🐔', '🐔', '🔺', '🟦'],
    ]),
    middle: written([
      ['A computer learned cats from pictures. Which picture will it call a cat?', '🐱 🐈 😺', '😸', '🐶', '🚗'],
      ['How does a computer learn to sort pictures?', '🖼️ 🖼️ 🖼️', 'It sees many examples', 'It guesses once', 'It reads your mind'],
      ['We only showed it red apples. Which apple may trick it?', '🍎 🍎 🍎', '🍏', '🍎', 'None of them'],
      ['The computer sorted a dog as a cat. What should we do?', '🐶 ➡️ 🐱', 'Show more dogs', 'Turn off the light', 'Give up'],
      ['Which one does not belong?', '🚗 🚌 🚲 🥕', '🥕', '🚌', '🚲'], ['Is the computer always right?', '🤖', 'No, so we check it', 'Yes, always', 'Only on Monday'],
    ]),
    older: written([
      ['A model is trained only on photos taken in daylight. Where will it struggle?', '☀️ ☀️ ☀️', 'Photos at night', 'Photos at noon', 'More daylight photos'],
      ['Why do we keep some data for testing?', 'train | test', 'To check it on new data', 'To make files bigger', 'To hide mistakes'],
      ['An AI helper gives an answer with no source. What do you do first?', '🤖 💬', 'Check it yourself', 'Copy it', 'Share it'],
      ['Which data is best for a fair model?', '📊', 'Many different people', 'Only my friends', 'One person, many times'],
      ['Which one should you never type into a chatbot?', '🔒', 'A password', 'A maths question', 'A story idea'],
      ['What is a label in training data?', '🖼️ → "cat"', 'The right answer', 'The file size', 'The colour'],
    ]),
  },
  screen: {
    young: written([
      ['Which one means play?', '🎵', '▶️', '🌳', '🍎'], ['Which one do you use to take a picture?', '🖼️', '📷', '🧦', '🥛'],
      ['Which one means home?', '📱', '🏠', '🐟', '🍕'], ['Which one makes the sound louder?', '👂', '🔊', '🧊', '🎈'],
      ['Which one means stop?', '✋', '⏹️', '🌼', '🍩'], ['Which one do you tap to call?', '👵', '📞', '🧸', '🚿'],
    ]),
    middle: written([
      ['What tells people what a page is about?', '📄', 'The title', 'The battery', 'The mouse'], ['What should a button say?', '🔘', 'What it does', 'Nothing', 'A secret'],
      ['Which words are easiest to read?', '👀', 'Big and dark', 'Tiny and grey', 'Yellow on white'], ['Who should test your app?', '📱', 'Someone who will use it', 'Nobody', 'Your cat'],
      ['A button does nothing when tapped. What is it?', '🐞', 'A bug', 'A picture', 'A title'], ['Where do people look first?', '📱', 'The top', 'The bottom corner', 'The back'],
    ]),
    older: written([
      ['Which tag makes the biggest heading?', 'HTML', '<h1>', '<p>', '<h6>'], ['Which language gives a page its colours?', '🎨', 'CSS', 'HTML', 'SQL'],
      ['Which tag makes a link?', '🔗', '<a>', '<b>', '<img>'], ['What makes a button respond to a tap?', '🔘', 'JavaScript', 'A heading', 'A colour'],
      ['Which tag shows a picture?', '🖼️', '<img>', '<ul>', '<title>'], ['A page looks wrong on a phone. What do you check first?', '📱', 'The layout width', 'The page title', 'The spelling'],
    ]),
  },
  story: {
    young: written([
      ['What comes first?', '🥚 🐣 🐔', '🥚', '🐔', '🐣'], ['What comes last?', '🌱 🌿 🌳', '🌳', '🌱', '🌿'], ['What do you do first in the morning?', '🌅', 'Wake up 😊', 'Go to bed 😴', 'Eat dinner 🍲'],
      ['Which one makes this sound: moo?', '🔊', '🐄', '🐓', '🐈'], ['Who can swim in the story?', '🌊', '🐟', '🐔', '🐘'], ['The cat is happy. Which face is it?', '🐱', '😺', '😿', '🙀'],
    ]),
    middle: written([
      ['A story needs three parts. What comes after the start?', '🎬', 'The middle', 'The credits', 'Nothing'], ['Which block starts a Scratch story?', '🟢', 'When flag clicked', 'Stop all', 'Hide'],
      ['Two characters talk at the same time. What should you add?', '💬 💬', 'A wait', 'More colours', 'A new laptop'], ['You want a new place in the story. What do you change?', '🏞️', 'The background', 'The volume', 'The mouse'],
      ['Which one makes a character walk?', '🚶', 'Move steps', 'Say hello', 'Play sound'], ['Your story is finished. What next?', '🎬', 'Show a friend and fix it', 'Delete it', 'Hide it'],
    ]),
    older: written([
      ['Your program does not work. What do you do first?', '🐞', 'Read the error', 'Delete everything', 'Buy a laptop'], ['What do you do before you write code?', '📝', 'Plan the steps', 'Print it', 'Share it'],
      ['Which plan is easiest to finish?', '🪜', 'Small steps', 'One huge step', 'No steps'], ['Who should try your project before you present?', '👥', 'A real user', 'Nobody', 'Only you'],
      ['You copied code you do not understand. What next?', '🤔', 'Explain each line', 'Hand it in', 'Rename it'], ['What makes a presentation strong?', '🎤', 'Show it working', 'Read long text', 'Speak very fast'],
    ]),
  },
};

/**
 * One question for each step asked for, all different, about what this lesson teaches. A topic
 * with no idea of its own uses the lesson's points, and only then the first thing everyone learns.
 */
export function climbRounds(lesson: Lesson, level: PlayLevel, steps: ReadonlyArray<1 | 2 | 3>, seed: number): Round[] {
  const r = seeded(seed);
  const own = ownQuestions(lesson);
  const idea = ideaFor(lesson, level);
  const code = own ?? (idea ? IDEAS[idea] : fromPoints(lesson) ?? IDEAS[baseIdea(lesson, level)]);
  const rounds: Round[] = [];
  for (const step of steps) {
    const makers = shuffle(r, step === 1 ? code.read : step === 2 ? code.find : code.write);
    const same = (round: Round) => rounds.some((item) => item.say === round.say && item.show === round.show);
    let round = makers[0](r);
    for (let tries = 1; tries < 60 && same(round); tries += 1) round = makers[tries % makers.length](r);
    rounds.push({ ...round, step });
  }
  return rounds;
}

/** Five questions. After two strong weeks the warm-up makes way for one more gap to fill. */
export function buildRounds(lesson: Lesson & { kind: PuzzleKind }, path: Path, seed: number): Round[] {
  // A lesson with its own questions has no warm-up from another subject.
  if (ownQuestions(lesson)) return climbRounds(lesson, path.level, path.harder ? [1, 2, 3, 3, 3] : path.writes ? [1, 1, 2, 3, 3] : [1, 1, 1, 2, 2], seed);
  if (path.harder) return climbRounds(lesson, path.level, [1, 2, 3, 3, 3], seed);
  const r = seeded(seed + 1);
  const puzzles = Q[lesson.kind][path.level === 'first' ? 'young' : path.level === 'older' ? 'older' : 'middle'];
  return [shuffle(r, puzzles)[0](r), ...climbRounds(lesson, path.level, path.writes ? [1, 2, 3, 3] : [1, 1, 2, 2], seed)];
}

/** The highest step passed without skipping one: every question on it was right the first time. */
export function stepReached(rounds: readonly Round[], firstTime: readonly boolean[]): Step {
  let reached: Step = 0;
  for (const step of [1, 2, 3] as const) {
    const at = rounds.flatMap((round, index) => (round.step === step ? [index] : []));
    if (!at.length || !at.every((index) => firstTime[index])) break;
    reached = step;
  }
  return reached;
}
