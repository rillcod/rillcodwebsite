/**
 * Read, find and write questions about what the class is really taught.
 *
 * One entry for each idea in the curriculum: Scratch blocks, Python, web pages, AI, video and more.
 * Every answer is worked out by rule or written by hand, so it is always right and costs nothing.
 * A topic that matches no idea gets its questions from the lesson's own points.
 */
import { ask, between, numbers, shuffle, type Maker, type Random } from './ask';
import type { PlayLevel } from './steps';

type Climb = { read: Maker[]; find: Maker[]; write: Maker[] };
/** What is said, what is shown, the right answer, two wrong ones. */
type Written = readonly [string, string, string, string, string];
/** Questions written for one lesson: what is said, what is shown, the right answer, two wrong ones. */
export type Quiz = { read: Written[]; find: Written[]; write: Written[] };

const pick = <T,>(r: Random, list: readonly T[]): T => list[Math.floor(r() * list.length)];
const some = (list: readonly Written[]): Maker => (r) => { const [say, show, right, a, b] = pick(r, list); return ask(r, say, show, right, [a, b]); };
/** Pairs of a thing and what it does: read shows the thing, find asks for it. */
const pairs = (list: ReadonlyArray<readonly [string, string]>, read: string, find: (what: string) => string): Pick<Climb, 'read' | 'find'> => ({
  read: [(r) => { const [a, b, c] = shuffle(r, list); return ask(r, read, a[0], a[1], [b[1], c[1]]); }],
  find: [(r) => { const [a, b, c] = shuffle(r, list); return ask(r, find(a[1]), '', a[0], [b[0], c[0]]); }],
});

/** Block, what the learner hears, and what happens. The pictures let a child who cannot read yet play. */
const BLOCKS = [
  ['🟦 move ➡️', 'walk', 'Walk 🚶'], ['🟪 say Hello 💬', 'talk', 'Talk 👄'], ['🟪 play sound 🔊', 'make a sound', 'Make a sound 🎵'],
  ['🟦 turn 🔄', 'spin', 'Spin 💫'], ['🟪 hide 👻', 'disappear', 'Disappear 💨'],
] as const;
const WAYS = [['🟦 go right ➡️', 'right', 'Right 👉'], ['🟦 go left ⬅️', 'left', 'Left 👈'], ['🟦 go up ⬆️', 'up', 'Up 👆'], ['🟦 go down ⬇️', 'down', 'Down 👇']] as const;
const STARTS = [
  ['🟨 when flag clicked 🚩', 'click the flag', 'Click the flag 🚩'], ['🟨 when space key pressed ⌨️', 'press the space key', 'Press space ⌨️'],
  ['🟨 when this sprite clicked 🐱', 'tap the cat', 'Tap the cat 🐱'], ['🟨 when loudness > 50 👏', 'clap loudly', 'Clap loudly 👏'],
] as const;
const NAMES = ['Ada', 'Tobi', 'Musa', 'Efe', 'Zainab'] as const;
const DEEDS = ['dance', 'jump', 'fly', 'wave'] as const;
const TAGS = [
  ['h1', 'a big heading', 'My School'], ['p', 'a paragraph', 'We love to learn.'], ['button', 'a button', 'Join us'], ['a', 'a link', 'Our photos'], ['li', 'one item in a list', 'Mathematics'],
] as const;

const threeOf = (list: ReadonlyArray<readonly [string, string, string]>, read: string, find: (what: string) => string, write: (what: string) => string, body: string): Climb => ({
  read: [(r) => { const [a, b, c] = shuffle(r, list); return ask(r, read, a[0], a[2], [b[2], c[2]]); }],
  find: [(r) => { const [a, b, c] = shuffle(r, list); return ask(r, find(a[1]), '🐱', a[0], [b[0], c[0]]); }],
  write: [(r) => { const [a, b, c] = shuffle(r, list); return ask(r, write(a[1]), body, a[0], [b[0], c[0]]); }],
});
const sayHi: Maker = (r) => { const n = between(r, 2, 9); return numbers(r, 'How many times will the cat say Hi?', `🟧 repeat ${n}\n    🟪 say Hi`, n); };
const findRepeat: Maker = (r) => { const n = between(r, 3, 9); return ask(r, `Tap the blocks that make the cat say Hi ${n} times.`, '🐱 💬', `🟧 repeat ${n}\n    🟪 say Hi`, [`🟧 repeat ${n + 1}\n    🟪 say Hi`, `🟧 repeat ${n}\n    🟪 hide`]); };
const FUNCTIONS = pairs([['def greet():', 'makes a new function'], ['greet()', 'runs the function'], ['return total', 'gives the answer back'], ['print(total)', 'shows a value on the screen']], 'What does this line do?', (what) => `Tap the line that ${what}.`);

export const IDEAS = {
  /* ---- Scratch ---- */
  block: threeOf(BLOCKS, 'Look at the block. What will the cat do?', (what) => `Tap the block that makes the cat ${what}.`, (what) => `The cat must ${what}. Tap the missing block.`, '🟨 when flag clicked\n❓'),
  direction: threeOf(WAYS, 'Look at the block. Where will the cat go?', (what) => `Tap the block that sends the cat ${what}.`, (what) => `The cat must go ${what}. Tap the missing block.`, '🟨 when flag clicked\n❓'),
  move: {
    read: [(r) => { const n = between(r, 3, 9) * 20, [x, y, to] = pick(r, [[n, 0, 'To the right'], [-n, 0, 'To the left'], [0, n, 'Up'], [0, -n, 'Down']] as const); return ask(r, 'The cat starts in the middle. Where will it go?', `🟦 go to x: ${x} y: ${y}`, to, shuffle(r, ['To the right', 'To the left', 'Up', 'Down'].filter((item) => item !== to))); }],
    find: [(r) => { const n = between(r, 3, 9) * 20; return ask(r, `Tap the block that puts the cat ${n} steps up from the middle.`, '🐱', `🟦 go to x: 0 y: ${n}`, [`🟦 go to x: ${n} y: 0`, `🟦 go to x: 0 y: -${n}`]); }],
    write: [
      (r) => { const x = between(r, 1, 4) * 10, y = between(r, 5, 9) * 10; return ask(r, `The cat must glide to x ${x}, y ${y}. Tap the missing number.`, `🟦 glide 1 secs to x: ${x} y: ❓`, String(y), [String(x), `-${y}`]); },
      (r) => { const n = between(r, 2, 9) * 10; return ask(r, 'The cat must always start in the middle. Tap the missing block.', `🟨 when flag clicked\n❓\n🟦 move ${n} steps`, '🟦 go to x: 0 y: 0', ['🟦 turn 15', `🟦 go to x: ${n} y: ${n}`]); },
    ],
  },
  event: threeOf(STARTS, 'What must you do to start this code?', (what) => `Tap the block that starts when you ${what}.`, (what) => `The cat must jump when you ${what}. Tap the missing block.`, '❓\n🟦 change y by 50'),
  talk: {
    read: [(r) => { const name = pick(r, NAMES); return ask(r, `You type ${name}. What will the cat say?`, '🟦 ask What is your name?\n🟪 say join Hello answer', `Hello ${name}`, ['Hello answer', name]); }],
    find: pairs([['🟦 ask What is your name?', 'asks a question'], ['🟪 say Hi for 2 seconds', 'talks, then stops'], ['🟪 switch backdrop to market', 'changes the place'], ['🟧 wait 2 seconds', 'waits its turn']], '', (what) => `Tap the block that ${what}.`).find,
    write: [
      (r) => { const name = pick(r, NAMES); return ask(r, `${name} types a name. The cat must say it back. Tap the missing part.`, '🟦 ask What is your name?\n🟪 say ❓', 'answer', ['your name', 'question']); },
      (r) => { const n = between(r, 2, 5); return ask(r, `The dog must wait until the cat finishes. Tap the missing block.`, `Cat: 🟪 say Hi for ${n} seconds\nDog: ❓\nDog: 🟪 say Hello`, `🟧 wait ${n} seconds`, ['🟪 hide', `🟪 say Hi`]); },
    ],
  },
  count: { read: [sayHi], find: [findRepeat], write: [(r) => { const n = between(r, 3, 9); return ask(r, `The cat must say Hi ${n} times. Tap the missing block.`, '❓\n    🟪 say Hi', `🟧 repeat ${n}`, [`🟧 wait ${n}`, `🟧 repeat ${n - 1}`]); }] },
  repeat: {
    read: [(r) => { const n = between(r, 2, 5), k = between(r, 2, 5); return numbers(r, 'How many steps will the cat move?', `🟧 repeat ${n}\n    🟦 move ${k} steps`, n * k); }, sayHi],
    find: [findRepeat],
    write: [
      (r) => { const n = between(r, 2, 6), k = between(r, 2, 5); return numbers(r, `The cat must move ${n * k} steps. Tap the missing number.`, `🟧 repeat ❓\n    🟦 move ${k} steps`, n); },
      (r) => { const n = between(r, 3, 9); return ask(r, `The cat must say Hi ${n} times. Tap the missing block.`, '❓\n    🟪 say Hi', `🟧 repeat ${n}`, [`🟧 wait ${n}`, `🟧 repeat ${n - 1}`]); },
    ],
  },
  score: {
    read: [(r) => { const need = between(r, 4, 9), have = need + between(r, -2, 3); return ask(r, 'What will the cat say?', `🟧 set score to ${have}\n🟧 if score > ${need}\n    🟪 say You win\n🟧 else\n    🟪 say Try again`, have > need ? 'You win' : 'Try again', ['You win', 'Try again', 'Nothing']); }],
    find: [
      (r) => { const n = between(r, 1, 5); return ask(r, `Tap the block that adds ${n} to the score.`, '⭐', `🟧 change score by ${n}`, [`🟧 set score to ${n}`, `🟧 change score by -${n}`]); },
      (r) => { const n = between(r, 1, 3); return ask(r, 'Tap the block that starts the score at zero.', `Lives: ${n}`, '🟧 set score to 0', ['🟧 change score by 1', '🟪 say score']); },
    ],
    write: [
      (r) => { const n = between(r, 2, 6); return ask(r, `Touching the apple must give ${n} points. Tap the missing block.`, '🟧 if touching 🍎\n    ❓', `🟧 change score by ${n}`, [`🟧 change score by -${n}`, `🟧 set score to ${n - 1}`]); },
      (r) => { const n = between(r, 5, 20); return ask(r, `You win when the score reaches ${n}. Tap the missing part.`, '🟧 if ❓\n    🟪 say You win', `score = ${n}`, [`score = ${n - 1}`, `lives = ${n}`]); },
    ],
  },
  ownBlock: {
    read: [(r) => { const n = between(r, 2, 5), deed = pick(r, DEEDS); return numbers(r, `How many times will the cat ${deed}?`, `🟥 define ${deed}\n🟨 when flag clicked\n${Array.from({ length: n }, () => `🟥 ${deed}`).join('\n')}`, n); }],
    find: [(r) => { const deed = pick(r, DEEDS); return ask(r, `Tap the block that teaches the cat a new block called ${deed}.`, '🐱', `🟥 define ${deed}`, [`🟥 ${deed}`, `🟪 say ${deed}`]); }],
    write: [(r) => { const deed = pick(r, DEEDS); return ask(r, `Now use the new block to make the cat ${deed}. Tap the missing part.`, `🟥 define ${deed}\n    🟦 turn 15\n🟨 when flag clicked\n    ❓`, `🟥 ${deed}`, [`🟥 define ${deed}`, `🟪 say ${deed}`]); }],
  },
  lights: threeOf([['🟦 when button A pressed', 'press button A', 'Press button A'], ['🟦 when button B pressed', 'press button B', 'Press button B'], ['🟦 on shake', 'shake the board', 'Shake the board'], ['🟦 on start', 'switch the board on', 'Switch it on']],
    'What must you do to start this code?', (what) => `Tap the block that starts when you ${what}.`, (what) => `The heart must show when you ${what}. Tap the missing block.`, '❓\n    🟩 show heart ❤️'),
  chart: {
    read: [(r) => { const a = between(r, 2, 6), b = between(r, 1, 6), name = pick(r, NAMES); return numbers(r, `How many mangoes did ${name} count?`, `${name}  ${'■ '.repeat(a)}\nBola  ${'■ '.repeat(b)}`, a); }],
    find: [(r) => { const n = between(r, 3, 6); return ask(r, `${pick(r, NAMES)} counted ${n}. Tap the right bar.`, '', '■ '.repeat(n).trim(), ['■ '.repeat(n - 1).trim(), '■ '.repeat(n + 1).trim()]); }],
    write: [
      (r) => { const a = between(r, 2, 4), b = between(r, 1, 3); return numbers(r, 'Fill in the total. Tap the missing number.', `Boys   ${a}\nGirls  ${b}\nTotal  ❓`, a + b); },
      some([['The chart needs a name. Tap the best title.', '❓\nRice   ■ ■ ■\nBeans  ■ ■', 'Food our class likes', 'Chart', 'Rice'], ['The rows need names. Tap the missing one.', 'Ways we come to school\nBus   ■ ■ ■\n❓  ■ ■', 'Walk', 'Rice', 'Blue']]),
    ],
  },
  sorter: {
    read: [(r) => { const [a, b] = shuffle(r, ['cat', 'dog', 'goat', 'hen', 'fish']); return ask(r, `The computer learned from these. You show it a new ${a}. What should it say?`, `${a} picture → ${a}\n${b} picture → ${b}`, a, [b, 'I give up']); }],
    find: [some([
      ['Tap the best pictures for teaching the word cat.', '🐱', 'Many different cats', 'One cat', 'Cats and shoes together'], ['Tap the best way to check the computer.', '🤖', 'Show a new picture', 'Show the same picture', 'Turn it off'],
      ['The computer calls a dog a cat. Tap the best fix.', 'dog → cat', 'Show it more dogs', 'Delete the dogs', 'Leave it'],
    ])],
    write: [
      (r) => { const n = between(r, 2, 9) * 10; return ask(r, 'Both groups must be fair. Tap the missing part.', `cats: ${n} pictures\ndogs: ❓`, `${n} pictures`, ['1 picture', 'no pictures']); },
      (r) => { const [a, b] = shuffle(r, ['mango', 'orange', 'banana', 'pawpaw']); return ask(r, 'Every picture needs a name. Tap the missing one.', `${b} picture → ${b}\n${a} picture → ❓`, a, [b, 'picture']); },
    ],
  },
  /* ---- Python ---- */
  python: {
    read: [
      (r) => { const name = pick(r, NAMES); return ask(r, 'What will this print?', `name = "${name}"\nprint("Hi", name)`, `Hi ${name}`, ['Hi name', name]); },
      (r) => { const a = between(r, 2, 9), b = between(r, 2, 6); return numbers(r, 'What will this print?', `x = ${a}\nx = x + ${b}\nprint(x)`, a + b); },
    ],
    find: pairs([['print("Hello")', 'shows words on the screen'], ['input("Your name? ")', 'asks the user a question'], ['score = 5', 'saves a number'], ['# my first game', 'is a note the computer skips'], ['name = "Ada"', 'saves some words']], '', (what) => `Tap the line that ${what}.`).find,
    write: [
      (r) => { const a = between(r, 2, 9), b = between(r, 2, 9); return ask(r, `This must print ${a + b}. Tap the missing part.`, `a = ${a}\nb = ${b}\nprint(❓)`, 'a + b', ['"a + b"', 'a, b']); },
      (r) => { const name = pick(r, NAMES); return ask(r, `This must print ${name}. Tap the missing part.`, 'print(❓)', `"${name}"`, [name, `"${name}`]); },
    ],
  },
  operators: {
    read: [(r) => { const a = between(r, 3, 9), b = between(r, 2, 5); return numbers(r, 'What will this print?', `print(${a} * ${b})`, a * b); }, (r) => { const a = between(r, 2, 9), b = between(r, 2, 4), c = between(r, 2, 4); return numbers(r, 'What will this print?', `print(${a} + ${b} * ${c})`, a + b * c); }],
    find: pairs([['*', 'multiplies'], ['/', 'divides'], ['-', 'takes away'], ['%', 'gives what is left over'], ['==', 'checks if two things are equal']], '', (what) => `Tap the sign that ${what}.`).find,
    write: [(r) => { const a = between(r, 5, 9), b = between(r, 2, 4), [sign, sum] = pick(r, [['+', a + b], ['-', a - b], ['*', a * b]] as const); return ask(r, `This must print ${sum}. Tap the missing sign.`, `print(${a} ❓ ${b})`, sign, ['+', '-', '*']); }],
  },
  io: {
    read: [(r) => { const name = pick(r, NAMES); return ask(r, `You type ${name}. What will this print?`, 'name = input("Name? ")\nprint("Welcome", name)', `Welcome ${name}`, ['Welcome name', 'Name?']); }],
    find: pairs([['input("Age? ")', 'asks the user'], ['print("Age")', 'shows words'], ['int("12")', 'turns words into a number'], ['print(f"Hi {name}")', 'puts a name inside a sentence']], '', (what) => `Tap the line that ${what}.`).find,
    write: [
      (r) => { const n = between(r, 1, 9); return ask(r, 'The age must be a number. Tap the missing word.', `age = ❓(input("Age? "))\nprint(age + ${n})`, 'int', ['str', 'print']); },
      (r) => { const item = pick(r, ['name', 'city', 'school', 'food']); return ask(r, `This must show the ${item} that was typed. Tap the missing part.`, `${item} = input("${item}? ")\nprint(f"You typed ❓")`, `{${item}}`, [item, `"${item}"`]); },
    ],
  },
  choose: {
    read: [(r) => { const need = between(r, 10, 18), have = need + between(r, -2, 2); return ask(r, 'What will this print?', `age = ${have}\nif age >= ${need}:\n    print("Yes")\nelse:\n    print("No")`, have >= need ? 'Yes' : 'No', ['Yes', 'No', 'Nothing']); }],
    find: [(r) => { const n = between(r, 10, 18); return ask(r, `Tap the line that checks if age is ${n} or more.`, '', `if age >= ${n}:`, [`if age <= ${n}:`, `age = ${n}`]); }],
    write: [
      (r) => { const n = between(r, 40, 60); return ask(r, `${n} or more is a pass. Tap the missing sign.`, `if score ❓ ${n}:\n    print("Pass")`, '>=', ['<', '==']); },
      (r) => { const word = pick(r, ['Try again', 'Not yet', 'Wrong']); return ask(r, `If the answer is not right, print ${word}. Tap the missing line.`, `if right:\n    print("Yes")\n❓\n    print("${word}")`, 'else:', ['if:', 'end:']); },
    ],
  },
  loops: {
    read: [
      (r) => { const n = between(r, 3, 9); return numbers(r, 'What is the last number this prints?', `for i in range(${n}):\n    print(i)`, n - 1); },
      (r) => { const n = between(r, 2, 5), k = between(r, 2, 4); return numbers(r, 'What will this print?', `total = 0\nfor i in range(${n}):\n    total = total + ${k}\nprint(total)`, n * k); },
    ],
    find: [(r) => { const n = between(r, 3, 9); return ask(r, `Tap the line that repeats ${n} times.`, '', `for i in range(${n}):`, [`if i == ${n}:`, `print(${n})`]); }],
    write: [
      (r) => { const n = between(r, 3, 9); return numbers(r, `This must print ${n} stars. Tap the missing number.`, 'for i in range(❓):\n    print("⭐")', n); },
      (r) => { const a = between(r, 2, 5), b = between(r, 6, 9); return ask(r, `This must add up to ${a + b}. Tap the missing line.`, `total = 0\nfor n in [${a}, ${b}]:\n    ❓\nprint(total)`, 'total = total + n', ['total = n', 'n = total']); },
    ],
  },
  functions: {
    read: [(r) => { const a = between(r, 2, 9), k = between(r, 2, 4); return numbers(r, 'What will this print?', `def grow(n):\n    return n * ${k}\nprint(grow(${a}))`, a * k); }, ...FUNCTIONS.read],
    find: FUNCTIONS.find,
    write: [
      (r) => { const sign = pick(r, ['+', '-', '*']); return ask(r, 'The function must give its answer back. Tap the missing word.', `def work(a, b):\n    ❓ a ${sign} b`, 'return', ['def', 'input']); },
      (r) => { const deed = pick(r, DEEDS); return ask(r, `Now run the function called ${deed}. Tap the missing line.`, `def ${deed}():\n    print("Done")\n❓`, `${deed}()`, [`def ${deed}`, `"${deed}"`]); },
    ],
  },
  lists: {
    read: [(r) => { const [a, b, c] = shuffle(r, NAMES), i = between(r, 0, 2); return ask(r, 'What will this print?', `names = ["${a}", "${b}", "${c}"]\nprint(names[${i}])`, [a, b, c][i], [a, b, c]); }],
    find: pairs([['names.append("Efe")', 'adds a name to the list'], ['names.remove("Efe")', 'takes a name out'], ['len(names)', 'counts the names'], ['names = []', 'starts an empty list']], '', (what) => `Tap the line that ${what}.`).find,
    write: [
      (r) => { const [a, b] = shuffle(r, NAMES); return ask(r, `This must print ${a}. Tap the missing number.`, `names = ["${a}", "${b}"]\nprint(names[❓])`, '0', ['1', '2']); },
      (r) => { const n = between(r, 2, 4); return ask(r, `This must print ${n}, how many names there are. Tap the missing word.`, `names = [${NAMES.slice(0, n).map((item) => `"${item}"`).join(', ')}]\nprint(❓(names))`, 'len', ['sum', 'input']); },
    ],
  },
  dictionary: {
    read: [(r) => { const [a, b] = shuffle(r, NAMES), x = between(r, 6, 9), y = between(r, 10, 14); return numbers(r, 'What will this print?', `ages = {"${a}": ${x}, "${b}": ${y}}\nprint(ages["${b}"])`, y); }],
    find: [(r) => { const a = pick(r, NAMES), n = between(r, 6, 14); return ask(r, `Tap the one that keeps ${a}’s age under the name.`, '', `{"${a}": ${n}}`, [`["${a}", ${n}]`, `"${a} ${n}"`]); }],
    write: [
      (r) => { const [a] = shuffle(r, NAMES), n = between(r, 6, 14); return ask(r, `This must print ${a}’s age. Tap the missing part.`, `ages = {"${a}": ${n}}\nprint(ages[❓])`, `"${a}"`, [a, '0']); },
      (r) => { const a = pick(r, NAMES), n = between(r, 6, 14); return ask(r, `Add ${a}, who is ${n}. Tap the missing sign.`, `ages["${a}"] ❓ ${n}`, '=', ['==', ':']); },
    ],
  },
  files: {
    ...pairs([['open("notes.txt", "w")', 'starts a new file to write in'], ['open("notes.txt", "r")', 'opens a file to read'], ['open("notes.txt", "a")', 'adds to the end of a file'], ['file.close()', 'closes the file']], 'What does this line do?', (what) => `Tap the line that ${what}.`),
    write: [some([
      ['Python must close the file by itself. Tap the missing word.', '❓ open("notes.txt") as file:\n    print(file.read())', 'with', 'for', 'if'], ['The new line must go at the end. Tap the missing letter.', 'open("notes.txt", "❓")', 'a', 'w', 'r'],
      ['Put the words into the file. Tap the missing word.', 'file.❓("Hello")', 'write', 'read', 'close'], ['Show what is in the file. Tap the missing word.', 'print(file.❓())', 'read', 'write', 'close'],
    ])],
  },
  errors: {
    read: [(r) => { const word = pick(r, ['cat', '12', '7', 'ten', 'five', '40']); return ask(r, 'What will this print?', `try:\n    n = int("${word}")\n    print("Fine")\nexcept ValueError:\n    print("Not a number")`, /\d/.test(word) ? 'Fine' : 'Not a number', ['Fine', 'Not a number', word]); }],
    find: pairs([['try:', 'starts code that may fail'], ['except ValueError:', 'catches the mistake'], ['print("Try again")', 'tells the user what to do'], ['int("12")', 'turns words into a number']], '', (what) => `Tap the line that ${what}.`).find,
    write: [some([
      ['Catch the mistake. Tap the missing line.', 'try:\n    age = int(answer)\n❓\n    print("Use numbers")', 'except ValueError:', 'else if:', 'stop:'], ['This line may fail. Tap the missing word.', '❓:\n    open("notes.txt")\nexcept FileNotFoundError:\n    print("No file")', 'try', 'for', 'def'],
      ['Help the user when it fails. Tap the best message.', 'except ValueError:\n    print(❓)', '"Type a number"', '"Error 5"', '""'],
    ])],
  },
  objects: {
    ...pairs([['class Dog:', 'describes a new kind of thing'], ['rex = Dog()', 'makes one dog'], ['rex.speak()', 'tells the dog to act'], ['rex.name = "Rex"', 'gives the dog a name']], 'What does this line do?', (what) => `Tap the line that ${what}.`),
    write: [some([
      ['Every action inside a class needs this word. Tap it.', 'class Dog:\n    def speak(❓):\n        print("Woof")', 'self', 'dog', 'class'], ['Now make Rex speak. Tap the missing line.', 'rex = Dog()\n❓', 'rex.speak()', 'speak.rex', 'def speak()'],
      ['A puppy must have all that a dog has. Tap the missing part.', 'class Puppy(❓):', 'Dog', 'self', 'rex'], ['Make one new dog. Tap the missing part.', 'rex = ❓', 'Dog()', 'class Dog', '"Dog"'],
    ])],
  },
  modules: {
    ...pairs([['import random', 'brings in the random tools'], ['random.randint(1, 6)', 'rolls a dice'], ['import math', 'brings in the maths tools'], ['math.sqrt(9)', 'finds a square root']], 'What does this line do?', (what) => `Tap the line that ${what}.`),
    write: [some([
      ['Bring in the tools first. Tap the missing word.', '❓ random\nprint(random.randint(1, 6))', 'import', 'print', 'def'], ['Use the maths tools. Tap the missing part.', 'import math\nprint(❓.sqrt(16))', 'math', 'sqrt', 'import'], ['Pick one name by chance. Tap the missing part.', 'import random\nprint(random.❓(names))', 'choice', 'print', 'len'],
    ])],
  },
  /* ---- Web, AI and media ---- */
  web: {
    read: [(r) => { const [a, b, c] = shuffle(r, TAGS); return ask(r, 'What will people see?', `<${a[0]}>${a[2]}</${a[0]}>`, a[1], [b[1], c[1]]); }],
    find: [(r) => { const [a, b, c] = shuffle(r, TAGS); return ask(r, `Tap the line that makes ${a[1]}.`, '', `<${a[0]}>${a[2]}</${a[0]}>`, [`<${b[0]}>${a[2]}</${b[0]}>`, `<${c[0]}>${a[2]}</${c[0]}>`]); }],
    write: [
      (r) => { const [a, b] = shuffle(r, TAGS); return ask(r, 'The line is not closed. Tap the missing part.', `<${a[0]}>${a[2]}❓`, `</${a[0]}>`, [`<${a[0]}>`, `</${b[0]}>`]); },
      (r) => { const colour = pick(r, ['blue', 'green', 'red', 'orange']); return ask(r, `The words must be ${colour}. Tap the missing word.`, `p {\n  ❓: ${colour};\n}`, 'color', ['size', 'words']); },
    ],
  },
  page: {
    ...pairs([['Welcome to our school', 'the title'], ['Join us', 'the button'], ['Call 0800 000 0000', 'the contact'], ['Home | About | Photos', 'the menu']], 'Which part of a website is this?', (what) => `Tap the words that belong on ${what}.`),
    write: [some([
      ['People must know what to tap. Tap the missing button words.', 'Buy our cakes\n[ ❓ ]', 'Order now', 'Button', 'Thing'], ['The page needs a title. Tap the best one.', '❓\nWe fix phones in one hour.', 'Quick Phone Repair', 'Page 1', 'Untitled'],
      ['People want to reach you. Tap what is missing.', 'Our shop\nOpen 9 to 5\n❓', 'Call or WhatsApp us', 'Goodbye', 'Loading'], ['The menu needs one more page. Tap the best one.', 'Home | About | ❓', 'Contact', 'Asdf', 'Home'],
    ])],
  },
  app: {
    ...pairs([['The user taps Save', 'input'], ['The app adds up the total', 'work'], ['The app shows ₦500', 'output'], ['The app keeps the list for tomorrow', 'storage']], 'Which part of an app is this?', (what) => `Tap the one that is ${what}.`),
    write: [some([
      ['Finish the plan. Tap the missing step.', '1. User types a name\n2. ❓\n3. App shows the saved list', 'App saves the name', 'User goes home', 'App turns red'], ['Nothing was typed. Tap the missing step.', 'if name is empty:\n    ❓', 'ask for the name again', 'save it anyway', 'close the phone'],
      ['Before you share the app, do this. Tap the missing step.', '1. Build it\n2. ❓\n3. Share it', 'Test it with a friend', 'Delete it', 'Hide it'],
    ])],
  },
  prompt: {
    read: [some([
      ['What will the AI give you?', 'Write a 4-line poem about rain.', 'A short poem', 'A picture', 'A long story'], ['What will the AI give you?', 'List 3 healthy snacks.', 'Three foods', 'One long essay', 'A song'],
      ['What will the AI give you?', 'Explain loops to a 9-year-old.', 'An easy explanation', 'A hard essay', 'A photo'], ['What will the AI give you?', 'Turn these notes into 5 questions.', 'Five questions', 'More notes', 'A video'],
    ])],
    find: [some([
      ['You want a short letter to your teacher. Tap the best prompt.', '', 'Write a polite 5-line letter to my teacher', 'letter', 'Write something'], ['You want help with fractions. Tap the best prompt.', '', 'Explain one half with a food example', 'maths', 'Do my homework'],
      ['You want a quiz on plants. Tap the best prompt.', '', 'Make 5 easy questions about plants', 'plants', 'Tell me everything'], ['Tap the prompt that is safe to send.', '', 'Give me ideas for a class play', 'My password is 1234', 'My home address is…'],
    ])],
    write: [some([
      ['Make the answer short. Tap the missing part.', 'Explain gravity ❓', 'in two sentences', 'please', 'now'], ['Say who it is for. Tap the missing part.', 'Explain the internet to ❓', 'a 7-year-old', 'computer', 'fast'],
      ['The AI can be wrong. Tap the missing step.', '1. Ask the AI\n2. ❓\n3. Use the answer', 'Check it in a book', 'Copy it', 'Close your eyes'], ['Show the AI what you like. Tap the missing part.', 'Write a joke like this one: ❓', 'an example joke', 'my password', 'nothing'],
    ])],
  },
  model: {
    read: [some([
      ['What did this model learn from?', 'photos → labels → model', 'Photos with labels', 'Nothing', 'Its own ideas'], ['It was trained only on day photos. Where will it struggle?', 'day photos → model', 'At night', 'At noon', 'In the morning'], ['The model says it is 60% sure. What does that mean?', 'cat 60%, dog 40%', 'It may be wrong', 'It is always right', 'It is broken'],
    ])],
    find: [some([
      ['Tap the fairest data for a face app.', '', 'Many different people', 'Only my friends', 'One person'], ['Tap the best way to test a model.', '', 'Use data it has not seen', 'Use the same data', 'Do not test it'], ['Tap what an AI must never decide alone.', '', 'Who gets medicine', 'A song to play', 'A colour'],
    ])],
    write: [
      (r) => { const n = between(r, 2, 9) * 50; return ask(r, 'Both groups must be fair. Tap the missing part.', `men: ${n} photos\nwomen: ❓`, `${n} photos`, ['5 photos', 'no photos']); },
      some([['Finish the steps. Tap the missing one.', '1. Collect data\n2. Train\n3. ❓\n4. Use it', 'Test', 'Sleep', 'Hide'], ['Tell people the truth. Tap the missing part.', 'This picture was made by ❓', 'AI', 'nobody', 'magic']]),
    ],
  },
  picture: {
    read: [some([
      ['What picture will this make?', 'A red bus in Benin City at night, cartoon style', 'A cartoon bus', 'A real photo of a cat', 'A blue car'], ['What picture will this make?', 'A smiling farmer holding yams, pencil drawing', 'A pencil drawing', 'A map', 'A video'], ['What picture will this make?', 'A robot reading under a mango tree, watercolour', 'A painted robot', 'A list', 'A song'],
    ])],
    find: [some([
      ['Tap the best prompt for a school poster.', '', 'Bright poster, happy pupils, big empty space for words', 'poster', 'nice picture'], ['Tap the part that says the style.', 'A lion, in a forest, cartoon', 'cartoon', 'A lion', 'in a forest'], ['Tap the part that says the place.', 'A lion, in a forest, cartoon', 'in a forest', 'A lion', 'cartoon'],
    ])],
    write: [some([
      ['Say the style. Tap the missing part.', 'A market in Lagos, ❓', 'watercolour style', 'very good', 'thing'], ['Say who is in it. Tap the missing part.', '❓ reading a book, cartoon', 'A small girl', 'Nice', 'Colour'], ['Be honest about it. Tap the missing words.', 'Picture ❓', 'made with AI', 'made by nobody', 'is real'],
    ])],
  },
  video: {
    ...pairs([['A boy opens a glowing box', 'what happens'], ['On a beach at sunset', 'the place'], ['The camera moves closer', 'the camera'], ['Soft drums and waves', 'the sound'], ['Cartoon style', 'the look']], 'Which part of a video prompt is this?', (what) => `Tap the part that tells ${what}.`),
    write: [some([
      ['Tell the camera what to do. Tap the missing part.', 'A dancer in a village square. ❓', 'The camera moves slowly around', 'Very nice', 'Password'], ['Every clip needs action. Tap the missing part.', 'A robot in a kitchen ❓', 'cooks jollof rice', 'is there', 'okay'],
      ['Finish the plan for your video. Tap the missing step.', '1. Write the story\n2. ❓\n3. Make each clip\n4. Join them', 'Draw each scene', 'Post it', 'Delete it'], ['Be honest with people. Tap the missing words.', 'Under your video, write: ❓', 'Made with AI', 'This is real', 'No comment'],
      ['The next clip must match. Tap the missing part.', 'Clip 1: a girl in a yellow dress\nClip 2: ❓', 'the same girl in the yellow dress', 'a new boy', 'a car'],
    ])],
  },
  story: {
    ...pairs([['Tobi loses the school trophy', 'the problem'], ['An old school in Benin City', 'the place'], ['Tobi, who is brave but careless', 'the main character'], ['The whole class finds it together', 'the ending']], 'Which part of the story is this?', (what) => `Tap ${what}.`),
    write: [some([
      ['Every story needs trouble. Tap the missing part.', 'Ada is ready for the race, but ❓', 'her shoes are gone', 'she is happy', 'it is a race'], ['Finish the story. Tap the best ending.', 'The lights go out. Musa builds a lamp.\n❓', 'Everyone can read again', 'The end is near', 'Musa is a boy'],
      ['Start with a surprise. Tap the best first line.', '❓', 'The robot had never cried before.', 'This is a story.', 'My name is story.'],
    ])],
  },
  script: {
    ...pairs([['ADA: Who took the trophy?', 'what someone says'], ['Musa runs into the hall', 'what someone does'], ['SCHOOL HALL, NIGHT', 'where and when'], ['(Thunder)', 'the sound']], 'What does this line in a script tell us?', (what) => `Tap the line that shows ${what}.`),
    write: [some([
      ['Say who is talking. Tap the missing part.', '❓: Quick, follow me!', 'MUSA', 'Quick', 'Hall'], ['Show it, do not just say it. Tap the best line.', 'Ada is scared. In the script write: ❓', 'Ada hides behind the door', 'Ada is a girl', 'Scared, scared'],
      ['Keep the time. Tap the missing number.', 'We read about 120 words in 1 minute.\nFor 5 minutes we write about ❓ words.', '600', '60', '5'],
    ])],
  },
  voice: {
    ...pairs([['A quiet room with the fan off', 'a clean recording'], ['Reading it aloud three times first', 'fewer mistakes'], ['Turning the music down when someone talks', 'words we can hear'], ['A slow zoom on a still picture', 'a picture that moves']], 'What does this give our film?', (what) => `Tap the one that gives ${what}.`),
    write: [some([
      ['Record it well. Tap the missing step.', '1. Read it aloud\n2. ❓\n3. Record one line', 'Find a quiet place', 'Turn on the TV', 'Shout'], ['The voice is hard to hear. Tap the fix.', 'Music: loud\nVoice: soft\n❓', 'Turn the music down', 'Add more music', 'Cut the voice'],
      ['Use music fairly. Tap the missing part.', 'We may use music that ❓', 'is free to use', 'we like most', 'is very loud'],
    ])],
  },
  edit: {
    ...pairs([['Cut', 'removes a part we do not need'], ['Captions', 'shows the words on the screen'], ['Trim', 'makes a clip shorter'], ['Export', 'saves the finished film']], 'What does this do in the editor?', (what) => `Tap the one that ${what}.`),
    write: [some([
      ['Put the work in order. Tap the missing step.', '1. Place the clips\n2. Add voices\n3. ❓\n4. Export', 'Watch it and fix it', 'Delete it', 'Post it'], ['A part is boring. Tap what to do.', 'Scene 3 is 40 seconds and nothing happens.\n❓', 'Make it shorter', 'Play it twice', 'Make it louder'],
      ['How long is it now? Tap the answer.', 'Scenes: 60 s + 90 s + 30 s = ❓', '3 minutes', '2 minutes', '5 minutes'],
    ])],
  },
  advert: {
    ...pairs([['Who broke the school robot?', 'makes people stop'], ['Watch the film on Friday', 'tells people what to do'], ['For families in Benin City', 'says who it is for'], ['A made-up promise', 'breaks trust']], 'What does this do in an advert?', (what) => `Tap the one that ${what}.`),
    write: [some([
      ['Tell them what to do. Tap the missing part.', 'A robot. A secret. One brave class. ❓', 'Watch it now', 'The end', 'We are good'], ['Which advert worked better? Tap it.', 'Advert A: 100 saw it, 5 opened it\nAdvert B: 100 saw it, 20 opened it', 'Advert B', 'Advert A', 'Both the same'],
      ['Keep it true. Tap the honest line.', '❓', 'Made by our class with AI', 'The best film on earth', 'Everyone has seen it'],
    ])],
  },
  judge: {
    ...pairs([['The ending surprised me', 'the story'], ['I could hear every word', 'the sound'], ['The same girl looked the same in every scene', 'the pictures'], ['No scene felt too long', 'the editing']], 'What is this person praising?', (what) => `Tap the note about ${what}.`),
    write: [some([
      ['Be kind and useful. Tap the best note.', 'Your film: ❓', 'Great ending. Make scene 2 shorter.', 'It is bad.', 'Okay.'], ['Score it fairly. Tap the missing part.', 'Look at the work, not ❓', 'who your friend is', 'the story', 'the sound'],
      ['Add the scores. Tap the total.', 'Story 8 + Sound 7 + Pictures 9 = ❓', '24', '23', '26'],
    ])],
  },
  design: {
    ...pairs([['Big, bold words at the top', 'the heading'], ['Dark words on a light page', 'easy reading'], ['Empty space around a picture', 'room to breathe'], ['The same two colours everywhere', 'a matching look']], 'What does this give a design?', (what) => `Tap the one that gives ${what}.`),
    write: [some([
      ['A poster needs one more thing. Tap it.', 'Science Fair\nSchool hall\n❓', 'Friday, 10 am', 'Hmm', 'Blue'], ['Make it easy to read. Tap the missing part.', 'White page, ❓ words', 'black', 'yellow', 'tiny'], ['Check before you print. Tap the missing step.', '1. Design it\n2. ❓\n3. Print it', 'Ask a friend to read it', 'Make it smaller', 'Hide it'],
    ])],
  },
} satisfies Record<string, Climb>;

export type Idea = keyof typeof IDEAS;
export type Lesson = { topic: string; points?: readonly string[]; /** The course's own name. */ course?: string; /** The lesson's own page, when one was written. */ page?: { quiz: Quiz } };
/** The lesson's own questions, when enough of them passed the check. */
export const ownQuestions = ({ page }: Lesson): Climb | null =>
  page && page.quiz.read.length && page.quiz.find.length && page.quiz.write.length ? { read: page.quiz.read.map((item) => some([item])), find: page.quiz.find.map((item) => some([item])), write: page.quiz.write.map((item) => some([item])) } : null;

const AI_AND_MEDIA: ReadonlyArray<[Idea, RegExp]> = [
  ['video', /\b(videos?|films?|movies?|clips?|animat\w+ with ai|storyboards?|veo|sora|capcut)\b/i],
  ['picture', /\b(images?|pictures? (with|using) ai|ai (art|pictures?|images?)|midjourney|photo ?edit\w*)\b/i],
  ['prompt', /\b(asking ai|prompts?|chatgpt|gemini|ai (helper|assistant|tools?|basics)|chatbots?)\b/i],
];
/** A film course is about making the film, so each stage of the work has its own questions and task. */
const FILM: ReadonlyArray<[Idea, RegExp]> = [
  ['page', /\bweb ?(sites?|pages?)\b/i], ['web', /\bhtml\b/i], ['judge', /\b(scor(e|ing)|judg\w+|review\w*|rehears\w*)\b/i], ['advert', /\b(adverts?|ads|advertis\w+|trailers?|audience)\b/i],
  ['voice', /\b(voices?|sounds?|narrat\w+|pictures move)\b/i], ['edit', /\b(edit\w*|captions?|how we (built|made) it)\b/i], ['script', /\bscripts?\b/i], ['video', /\b(storyboards?|scenes?|shots?)\b/i], ['story', /\b(stor(y|ies)|characters?|epic)\b/i],
];
const MODEL: [Idea, RegExp] = ['model', /\b(ai|neural|machine learning|models?|train(ing)?|ethics|bias)\b/i];
const WEB: ReadonlyArray<[Idea, RegExp]> = [
  ['web', /\b(html|css|tags?|styling)\b/i], ['page', /\b(web ?sites?|web ?pages?|landing pages?|wordpress|blogs?)\b/i],
  ['app', /\b(apps?|flask|back ?ends?|database|forms?|product)\b/i], ['design', /\b(design\w*|canva|posters?|logos?|flyers?|graphics?|ui|ux)\b/i],
];
/** First match wins, so the narrower ideas come before the wide ones. */
const PYTHON: ReadonlyArray<[Idea, RegExp]> = [
  ['objects', /\b(objects?|object-oriented|oop|classes|inheritance|methods?)\b/i], ['files', /\b(files?|csv)\b/i], ['errors', /\b(errors?|try|except\w*|debug\w*|bugs?)\b/i], ['dictionary', /\bdictionar\w+/i],
  ['lists', /\b(lists?|tuples?|arrays?|comprehensions?)\b/i], ['modules', /\b(modules?|packages?|librar\w+)\b/i], ['functions', /\bfunctions?\b/i], ['loops', /\b(loops?|iterat\w+|repeat\w*|while)\b/i],
  ['choose', /\b(if|else|elif|condition\w*|decisions?|logic|booleans?)\b/i], ['io', /\b(input|output|format\w*|strings?)\b/i], ['operators', /\b(operators?|expressions?|maths?|calculat\w*)\b/i],
  ['chart', /\b(charts?|graphs?|survey\w*|pandas|statistics)\b/i], ['python', /\b(python|variables?|programming|coding)\b/i],
];
const SCRATCH: ReadonlyArray<[Idea, RegExp]> = [
  ['lights', /\b(micro:?bit|leds?|robots?|circuits?|lights?)\b/i], ['chart', /\b(charts?|graphs?|survey\w*)\b/i], ['sorter', /\b(ai|machine learning|train(ing)?|sort(er|ing)?|recogni\w+|models?)\b/i], ['ownBlock', /\b(functions?|own blocks?|my blocks?)\b/i],
  ['repeat', /\b(loops?|repeat\w*|patterns?|iterat\w+)\b/i], ['event', /\b(events?|sens(e|ing|ors?)|keys?|controls?)\b/i], ['talk', /\b(stor(y|ies)|storytelling|dialogue|conversations?|talk\w*|quiz\w*)\b/i],
  ['move', /\b(coordinates?|mov(e|es|ing|ement)|positions?|navigat\w+|directions?)\b/i], ['score', /\b(variables?|scor(e|es|ing)|lives|levels?|points?|if|else|condition\w*|decisions?|games?)\b/i], ['block', /\bscratch\b/i],
];
const first = (list: ReadonlyArray<[Idea, RegExp]>, text: string) => list.find(([, words]) => words.test(text))?.[0];

/** What kind of course it is. A Python course never gets Scratch blocks or a poster, whatever a topic is called. */
type Family = 'scratch' | 'python' | 'web' | 'robots' | 'media' | 'ai' | null;
const FAMILIES: ReadonlyArray<[Exclude<Family, null>, RegExp]> = [
  ['scratch', /\bscratch\b/i], ['python', /\b(python|pygame)\b/i], ['web', /\b(web|html|css|website|apps?)\b/i], ['robots', /\b(robot\w*|micro:?bit|arduino|electronics)\b/i],
  ['media', /\b(art|video|film|design|animation|storytelling|graphics?)\b/i], ['ai', /\b(ai|artificial intelligence|machine learning)\b/i],
];
export const courseFamily = (course = ''): Family => FAMILIES.find(([, words]) => words.test(course))?.[0] ?? null;

function orderFor(lesson: Lesson, level: PlayLevel): ReadonlyArray<[Idea, RegExp]> {
  const code = PYTHON.filter(([idea]) => idea !== 'chart');
  switch (courseFamily(lesson.course)) {
    case 'scratch': return [[AI_AND_MEDIA[2][0], /\basking ai\b/i], ...SCRATCH];
    case 'python': return [...PYTHON, ...AI_AND_MEDIA, MODEL, WEB[0]];
    case 'web': return [...WEB.slice(0, 2), ...AI_AND_MEDIA, ...code, ...WEB.slice(2), MODEL];
    case 'robots': return SCRATCH;
    case 'media': return [...(/\bfilm\b/i.test(lesson.course ?? '') ? FILM : []), ...AI_AND_MEDIA, ...WEB, MODEL];
    case 'ai': return [...AI_AND_MEDIA, MODEL, ...WEB, ...PYTHON];
    default: {
      if (level === 'older' || /\b(python|javascript)\b/i.test(lesson.topic)) return [...AI_AND_MEDIA, MODEL, ...WEB, ...PYTHON];
      // Scratch chatbots are taught as conversations; a real chatbot is a prompt.
      return [...AI_AND_MEDIA.filter(([idea]) => idea !== 'prompt' || /prompt|chatgpt|gemini/i.test(lesson.topic)), ...SCRATCH, ...WEB];
    }
  }
}

/** What this lesson is about, from its course, its topic, then its own points. Null when nothing fits. */
export function ideaFor(lesson: Lesson, level: PlayLevel): Idea | null {
  const order = orderFor(lesson, level);
  // The notes decide only when most of them agree.
  const votes = (lesson.points ?? []).map((point) => first(order, point));
  const agreed = votes.find((vote) => vote && votes.filter((item) => item === vote).length * 2 > votes.length);
  const idea = first(order, lesson.topic) ?? agreed ?? null;
  const family = courseFamily(lesson.course);
  if (level !== 'first' || (family && family !== 'scratch' && family !== 'robots')) return idea;
  // A child who cannot read yet gets the picture version of the same idea.
  const easy: Partial<Record<Idea, Idea>> = { move: 'direction', repeat: 'count', event: 'event', lights: 'lights', sorter: 'sorter' };
  return (idea && easy[idea]) ?? 'block';
}

/** Where every course begins, for a lesson that matches nothing and has nothing written. */
export const baseIdea = (lesson: Lesson, level: PlayLevel): Idea =>
  ({ scratch: 'block', python: 'python', web: 'page', robots: 'lights', media: 'picture', ai: 'prompt' } as const)[courseFamily(lesson.course) ?? (level === 'older' ? 'python' : 'scratch')];

const SMALL = new Set('about above after again always because before being between could does doing during every first from have into just like make makes many more most must need only other over same should some such than that their them then there these they thing things this those through under until used uses using very want what when where which while will with without would your'.split(' '));
const plain = (text: string) => text.replace(/\s+/g, ' ').replace(/[.;]+$/, '').trim();

/**
 * Questions made from the lesson's own points, for a topic nobody planned for. The answer is always
 * the lesson's own words. Null when the lesson has too little written to ask about.
 */
export function fromPoints(lesson: Lesson): Climb | null {
  const points = [...new Set((lesson.points ?? []).map(plain))].filter((item) => item.length > 12 && item.length < 110);
  const words = [...new Set(points.flatMap((item) => item.match(/\b[A-Za-z][a-z]{3,}\b/g) ?? []).filter((word) => !SMALL.has(word.toLowerCase())).map((word) => word.toLowerCase()))];
  if (points.length < 2 || words.length < 6) return null;
  const topic = plain(lesson.topic);
  const other = ['How to cook rice and beans', 'The rivers of Nigeria', 'How to tie a shoe', 'The planets around the sun', 'How to play the drums', 'The parts of a flower'];
  const gap: Maker = (r) => {
    const point = pick(r, points);
    const inside = (point.match(/\b[A-Za-z][a-z]{3,}\b/g) ?? []).filter((word) => !SMALL.has(word.toLowerCase()));
    const right = pick(r, inside.length ? inside : [words[0]]);
    const wrong = shuffle(r, words.filter((word) => !new RegExp(`\\b${word}\\b`, 'i').test(point)));
    return ask(r, 'One word is missing. Tap it.', point.replace(new RegExp(`\\b${right}\\b`), '❓'), right.toLowerCase(), [...wrong, 'nothing', 'nobody'].slice(0, 2));
  };
  const belongs = (say: string): Maker => (r) => { const [a, b] = shuffle(r, other); return ask(r, say, topic, pick(r, points), [a, b]); };
  return { read: [belongs('Which one is part of this lesson?')], find: [belongs('Tap the thing you learned today.'), belongs('Tap the one your teacher taught.')], write: [gap] };
}
