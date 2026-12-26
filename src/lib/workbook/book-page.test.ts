import { describe, expect, it, vi } from 'vitest';
import { schemeWeeks, type TermScheme } from '@/lib/academic/term-scheme';
import { climbRounds } from '@/lib/practice/game';
import { writeBookPages, type Ask } from '@/lib/server/write-book-pages';
import { pageProblems, readBookPage, savedPage, sourceAbout, sourceForPart, type PageLesson } from './book-page';
import { lessonsWithoutPage } from './lesson-guide';
import { buildTermBookHTML } from './term-book';

vi.mock('server-only', () => ({}));

const ask = (name: string, n: number) => ({ ask: `${name} ${n}?`, show: name === 'write' ? 'Press ____.' : '', right: `yes ${n}`, wrong: [`no ${n}`, `never ${n}`] });
const page = (week: number, title = `Make table ${week}`, more = {}) => ({
  week, title, end: 'A price list <b>table</b>.', why: 'Shops need prices.', use: 'show the prices', see: 'Rice, 500 naira. Beans, 400 naira.', ask: 'Make a price list for Mama Tee.', words: 'Draw a table in your exercise book.',
  steps: [
    { say: 'Which one is a row?', write: 'circle', choices: ['Across', 'Down'], answer: 'Across' }, { say: 'Write two items.', write: 'lines', choices: [], answer: 'Rice, beans' },
    { say: 'Draw the table.', write: 'draw', choices: [], answer: 'Two columns' }, { say: 'In Word, press Insert, then Table.', write: 'do', choices: [], answer: 'A table shows' },
  ],
  wrong: { story: 'Tunde paid too much.', bad: 'rice beans 500 400', fix: [{ ask: 'Rice costs', answer: '500' }, { ask: 'Beans cost', answer: '400' }, { ask: 'Put each on', answer: 'its own row' }] },
  tests: [{ try: 'Ask a friend for a price', should: 'They find it' }, { try: 'Count the rows', should: 'Three' }, { try: 'Read it aloud', should: 'No mistake' }],
  quiz: { read: [1, 2, 3].map((n) => ask('read', n)), find: [1, 2, 3].map((n) => ask('find', n)), write: [1, 2, 3].map((n) => ask('write', n)) }, ...more,
});
const lesson = (week: number): PageLesson => ({ week, topic: `Tables ${week}`, points: ['Rows and columns'], goals: [], task: '' });
const place = { course: 'Microsoft Word', grade: 'JSS 1', level: '', project: 'A flyer' };
/** Marks every question right, whatever order the options were shown in. */
const marks = (prompt: string) => ({ answers: [...prompt.matchAll(/^\d+\. \(.*A: (.*?) \| B: (.*?) \| C: (.*)$/gm)].map(([, ...options]) => 'ABC'[options.findIndex((item) => item.startsWith('yes'))]), false: [] });

describe('a page written for one lesson', () => {
  it('is ready when every part is there', () => {
    expect(pageProblems(readBookPage(page(1)))).toEqual([]);
  });

  it('says exactly what to put right', () => {
    const words = (more: object) => pageProblems(readBookPage(page(1, undefined, more)), ['Draw a robot']).map((item) => item.words).join(' ');
    expect(words({ title: 'Draw a robot!' })).toContain('used by another lesson');
    expect(words({ steps: page(1).steps.map((step) => ({ ...step, write: 'do' })) })).toContain('done on paper');
    expect(words({ see: 'A screen showing Word with a table.' })).toContain('not a description of a screen');
    expect(words({ tests: [] })).toContain('three things to try');
    expect(words({ quiz: { ...page(1).quiz, read: [{ ask: 'Same?', show: '', right: 'yes', wrong: ['Yes', 'no'] }] } })).toContain('quiz.read');
    expect(pageProblems(readBookPage(null)).length).toBeGreaterThan(5);
  });

  it('is used only while the lesson is still about the same topic', () => {
    const week = { topic: 'Tables', lesson_plan: { book_page: { ...page(1), topic: 'Tables' } } };
    expect(savedPage(week)?.title).toBe('Make table 1');
    expect(savedPage({ ...week, topic: 'Mail merge' })).toBeUndefined();
    expect(savedPage({ topic: 'Tables', lesson_plan: { book_page: 'x' } })).toBeUndefined();
  });
});

describe('writing the pages', () => {
  it('writes each lesson, sends a poor page back once, and keeps the rest', async () => {
    const prompts: string[] = [];
    const answer: Ask = async (_system, prompt) => {
      if (prompt.startsWith('1. Answer')) return marks(prompt);
      prompts.push(prompt);
      const weeks = [...prompt.matchAll(/^Lesson (\d+):/gm)].map((found) => Number(found[1]));
      const again = prompt.includes('WAS SENT BACK');
      return { pages: weeks.map((week) => (week === 2 && !again ? page(week, undefined, { tests: [] }) : week === 3 ? page(week, undefined, { steps: [] }) : page(week))) };
    };
    const { pages, left } = await writeBookPages(place, [1, 2, 3].map(lesson), [], '', answer);
    expect([...pages.keys()].sort()).toEqual([1, 2]);
    expect(left).toEqual([{ week: 3, why: 'There must be 4 or 5 steps.' }]);
    // Once together, once put right together, and once more alone for the one still left.
    expect(prompts).toHaveLength(3);
    expect(prompts[1]).not.toContain('Lesson 1:');
    expect(prompts[1]).toContain('three things to try');
  });

  it('takes out a question the second reader answers differently, and sends back a false answer', async () => {
    let turns = 0;
    const answer: Ask = async (_system, prompt) => {
      if (!prompt.startsWith('1. Answer')) return { pages: [page(1)] };
      turns += 1;
      const read = marks(prompt);
      return { answers: ['X', ...read.answers.slice(1)], false: [{ at: '1.2', because: 'Beans is not a price' }] };
    };
    const { pages } = await writeBookPages(place, [lesson(1)], [], '', answer);
    expect(turns).toBe(2);
    expect(pages.get(1)!.quiz.read).toHaveLength(2);
    expect(pages.get(1)!.quiz.write).toHaveLength(3);
  });

  it('changes nothing when the AI does not answer', async () => {
    const { pages, left } = await writeBookPages(place, [lesson(1)], [], '', async () => null);
    expect(pages.size).toBe(0);
    expect(left).toHaveLength(1);
  });
});

describe('the book of a subject nobody planned for', () => {
  const plan = { weeks: [1, 2, 3].map((week) => ({ week, topic: `Tables ${week}`, subtopics: ['Rows'], lesson_plan: { book_page: { ...page(week), topic: `Tables ${week}` } } })) };
  const scheme = (weeks: TermScheme['weeks']): TermScheme => ({ id: 'p', classId: 'c', className: 'JSS 1', schoolName: 'School', courseTitle: 'Microsoft Word', termLabel: 'x', currentWeek: null, state: 'undated', weeks });

  it('prints each lesson’s own work, with answers only in the teacher’s copy', () => {
    const weeks = schemeWeeks(plan, null);
    expect(lessonsWithoutPage(weeks, { className: 'JSS 1', courseTitle: 'Microsoft Word' })).toEqual([]);
    const learner = buildTermBookHTML(scheme(weeks)), teacher = buildTermBookHTML(scheme(weeks), { teacher: true });
    for (const n of [1, 2, 3]) expect(learner).toContain(`Level 2: Make table ${n}`);
    expect(learner).toContain('Tunde paid too much.');
    expect(learner).not.toContain('>Rice, beans<');
    expect(teacher).toContain('>Rice, beans<');
    expect(learner).not.toContain('<b>table</b>');
  });

  it('asks the lesson’s own questions on the phone and on paper', () => {
    const [week] = schemeWeeks(plan, null);
    const rounds = climbRounds({ ...week, course: 'Microsoft Word' }, 'middle', [1, 2, 3], 7);
    expect(rounds.map((round) => round.options[round.answer].slice(0, 3))).toEqual(['yes', 'yes', 'yes']);
  });

  it('asks for pages in a new subject, and leaves handmade coding pages alone', () => {
    const word = schemeWeeks({ weeks: [{ week: 1, topic: 'Mail Merge' }, { week: 2, topic: 'First Assessment' }, { week: 3, topic: 'Lining Up Text and Making Lists' }] }, null);
    expect(lessonsWithoutPage(word, { className: 'JSS 1', courseTitle: 'Microsoft Word' }).map((week) => week.week)).toEqual([1, 3]);
    const code = schemeWeeks({ weeks: [{ week: 1, topic: 'For Loops in Python' }] }, null);
    expect(lessonsWithoutPage(code, { className: 'JSS 1', courseTitle: 'Python for Beginners' })).toEqual([]);
  });
});

describe('a long document', () => {
  const book = Array.from({ length: 60 }, (_, n) => `# Chapter ${n + 1}\n${`Words about chapter ${n + 1} and thing${n + 1}. `.repeat(30)}`).join('\n');
  it('gives each part its own share and the headings of the whole', () => {
    const first = sourceForPart(book, 1, 3, 20_000), last = sourceForPart(book, 3, 3, 20_000);
    expect(first.length).toBeLessThanOrEqual(20_000);
    expect(first).toContain('# Chapter 60');
    expect(first).toContain('about chapter 2 and');
    expect(last).toContain('about chapter 45 and');
    expect(sourceForPart('short', 2)).toBe('short');
  });
  it('finds the paragraphs a lesson is about', () => {
    const found = sourceAbout(book, 'thing41', 4000);
    expect(found).toContain('about chapter 41');
    expect(found.length).toBeLessThanOrEqual(4000);
  });
});
