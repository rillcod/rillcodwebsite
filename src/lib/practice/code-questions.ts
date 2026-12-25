/**
 * Read, find and write questions about real code, from one Scratch block to a Python loop.
 *
 * Every answer is worked out by rule. Each stage adds one idea to the stage before it.
 */
import { ask, between, numbers, shuffle, type Maker } from './ask';

export type Stage = 'block' | 'repeat' | 'score' | 'python' | 'pythonLoop' | 'web';

/** Block, what the learner hears, and what happens. The pictures let a child who cannot read yet play. */
const BLOCKS = [
  ['🟦 move ➡️', 'walk', 'Walk 🚶'], ['🟪 say Hello 💬', 'talk', 'Talk 👄'], ['🟪 play sound 🔊', 'make a sound', 'Make a sound 🎵'],
  ['🟦 turn 🔄', 'spin', 'Spin 💫'], ['🟪 hide 👻', 'disappear', 'Disappear 💨'],
] as const;
const TAGS = [
  ['h1', 'a big heading', 'My School'], ['p', 'a paragraph', 'We love to learn.'], ['button', 'a button', 'Join us'], ['a', 'a link', 'Our photos'], ['li', 'one item in a list', 'Mathematics'],
] as const;
const NAMES = ['Ada', 'Tobi', 'Musa', 'Efe', 'Zainab'];
const pick = <T,>(r: () => number, list: readonly T[]) => shuffle(r, list)[0];

export const CODE: Record<Stage, { read: Maker[]; find: Maker[]; write: Maker[] }> = {
  block: {
    read: [(r) => { const [a, b, c] = shuffle(r, BLOCKS); return ask(r, 'Look at the block. What will the cat do?', `🐱\n${a[0]}`, a[2], [b[2], c[2]]); }],
    find: [(r) => { const [a, b, c] = shuffle(r, BLOCKS); return ask(r, `Tap the block that makes the cat ${a[1]}.`, `🐱 ${a[2].split(' ').pop()}`, a[0], [b[0], c[0]]); }],
    write: [(r) => { const [a, b, c] = shuffle(r, BLOCKS); return ask(r, `The cat must ${a[1]}, then ${b[1]}. Tap the missing block.`, `🟨 when flag clicked\n${a[0]}\n❓`, b[0], [a[0], c[0]]); }],
  },
  repeat: {
    read: [
      (r) => { const n = between(r, 2, 5), k = between(r, 2, 5); return numbers(r, 'How many steps will the cat move?', `🟧 repeat ${n}\n    🟦 move ${k} steps`, n * k); },
      (r) => { const n = between(r, 3, 9); return numbers(r, 'How many times will the cat say Hi?', `🟧 repeat ${n}\n    🟪 say Hi`, n); },
    ],
    find: [(r) => { const n = between(r, 3, 9); return ask(r, `Tap the blocks that make the cat say Hi ${n} times.`, '🐱 💬', `🟧 repeat ${n}\n    🟪 say Hi`, [`🟧 repeat ${n + 1}\n    🟪 say Hi`, `🟧 repeat ${n}\n    🟪 hide`]); }],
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
  python: {
    read: [
      (r) => { const name = pick(r, NAMES); return ask(r, 'What will this print?', `name = "${name}"\nprint("Hi", name)`, `Hi ${name}`, ['Hi name', name]); },
      (r) => { const a = between(r, 2, 9), b = between(r, 2, 6); return numbers(r, 'What will this print?', `x = ${a}\nx = x + ${b}\nprint(x)`, a + b); },
    ],
    find: [(r) => {
      const [a, b, c] = shuffle(r, [['shows words on the screen', 'print("Hello")'], ['asks the user a question', 'input("Your name? ")'], ['saves a number', 'score = 5'], ['is a note the computer skips', '# my first game'], ['saves some words', 'name = "Ada"']] as const);
      return ask(r, `Tap the line that ${a[0]}.`, '🐍', a[1], [b[1], c[1]]);
    }],
    write: [
      (r) => { const a = between(r, 2, 9), b = between(r, 2, 9); return ask(r, `This must print ${a + b}. Tap the missing part.`, `a = ${a}\nb = ${b}\nprint(❓)`, 'a + b', ['"a + b"', 'a, b']); },
      (r) => { const name = pick(r, NAMES); return ask(r, `This must print ${name}. Tap the missing part.`, 'print(❓)', `"${name}"`, [name, `"${name}`]); },
      (r) => { const n = between(r, 1, 5); return ask(r, 'The age must be a number. Tap the missing word.', `age = ❓(input("Age? "))\nprint(age + ${n})`, 'int', ['str', 'print']); },
    ],
  },
  pythonLoop: {
    read: [
      (r) => { const n = between(r, 3, 9); return numbers(r, 'What is the last number this prints?', `for i in range(${n}):\n    print(i)`, n - 1); },
      (r) => { const n = between(r, 2, 5), k = between(r, 2, 4); return numbers(r, 'What will this print?', `total = 0\nfor i in range(${n}):\n    total = total + ${k}\nprint(total)`, n * k); },
    ],
    find: [
      (r) => { const n = between(r, 3, 9); return ask(r, `Tap the line that repeats ${n} times.`, '🔁', `for i in range(${n}):`, [`if i == ${n}:`, `print(${n})`]); },
      (r) => { const n = between(r, 10, 18); return ask(r, `Tap the line that checks if age is ${n} or more.`, '🔎', `if age >= ${n}:`, [`if age <= ${n}:`, `age = ${n}`]); },
    ],
    write: [
      (r) => { const n = between(r, 3, 9); return numbers(r, `This must print ${n} stars. Tap the missing number.`, 'for i in range(❓):\n    print("⭐")', n); },
      (r) => { const a = between(r, 2, 5), b = between(r, 6, 9); return ask(r, `This must add up to ${a + b}. Tap the missing line.`, `total = 0\nfor n in [${a}, ${b}]:\n    ❓\nprint(total)`, 'total = total + n', ['total = n', 'n = total']); },
    ],
  },
  web: {
    read: [(r) => { const [a, b, c] = shuffle(r, TAGS); return ask(r, 'What will people see?', `<${a[0]}>${a[2]}</${a[0]}>`, a[1], [b[1], c[1]]); }],
    find: [(r) => { const [a, b, c] = shuffle(r, TAGS); return ask(r, `Tap the line that makes ${a[1]}.`, '🌐', `<${a[0]}>${a[2]}</${a[0]}>`, [`<${b[0]}>${a[2]}</${b[0]}>`, `<${c[0]}>${a[2]}</${c[0]}>`]); }],
    write: [
      (r) => { const [a, b] = shuffle(r, TAGS); return ask(r, 'The line is not closed. Tap the missing part.', `<${a[0]}>${a[2]}❓`, `</${a[0]}>`, [`<${a[0]}>`, `</${b[0]}>`]); },
      (r) => { const colour = pick(r, ['blue', 'green', 'red', 'orange']); return ask(r, `The words must be ${colour}. Tap the missing word.`, `p {\n  ❓: ${colour};\n}`, 'color', ['size', 'words']); },
    ],
  },
};
