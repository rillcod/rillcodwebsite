import { describe, expect, it } from 'vitest';
import { rightOption } from './lesson-writing';

describe('what the learner must never see', () => {
  const block = (content: string, title = '') => tidyLesson({ content_layout: [{ type: 'text', content }, { type: 'steps-list', title, steps: ['Turn the camera.', 'Look again.'] }] }).data.content_layout;
  it('takes out the writer\'s own labels', () => {
    expect(block('**THE TWIST**\nMusa arrives late.', 'THE TWIST: Musa')).toMatchObject([{ content: 'Musa arrives late.' }, { title: 'Musa' }]);
    expect(block('The trouble with Musa is his bag.', 'The trouble with bags')).toMatchObject([{ content: 'The trouble with Musa is his bag.' }, { title: 'The trouble with bags' }]);
  });
  it('asks for a reason before the second program', () => {
    const layout = [{ type: 'key-terms', terms: [{ term: 'List', definition: 'Many items' }, { term: 'Index', definition: 'A place' }] }, { type: 'code', language: 'python', content: 'print(3)' }];
    expect(tidyLesson({ content_layout: layout }, { guided: { code: 'print(1)' } }).problems.join()).toMatch(/Before the second example/);
  });
  it('wants no code box when the lesson has no code', () => {
    expect(notesProblems('Tobi plans. '.repeat(300) + '```python\nx\n```', { who: 'Tobi', grade: 'JSS 1', code: false }).join()).toMatch(/no code box/);
  });
});

describe('the right answer of a question', () => {
  it('is found however it was saved', () => {
    const options = ['4', '2', 'Bala', 'An error'];
    expect(rightOption({ options, correctAnswer: 2 })).toBe(2);
    expect(rightOption({ options, correct_answer: 'Bala' })).toBe(2);
    expect(rightOption({ options, correct_answer: 'D' })).toBe(3);
    expect(rightOption({ options, correct_answer: '2' })).toBe(1);
    expect(rightOption({ options, correct_answer: '' })).toBe(-1);
    expect(rightOption({ options: ['', ''], correctAnswer: 0 })).toBe(-1);
  });
});
import { joinGuide, lessonForWriter, lessonToRead, lessonWritingPrompt, notesProblems, pictureItems, placeFor, tidyLesson } from './lesson-writing';

const quiz = (question: string, extra = {}) => ({ type: 'quiz', question, options: ['3', '4', '5', '6'], correctAnswer: 1, explanation: 'Bola sold four.', ...extra });
const good = {
  story: { who: 'Bola', where: 'a tuck shop', problem: 'Bola forgets what was sold.', build: 'a sales counter' },
  title: 'Count what Bola sells', description: 'You make a counter.', video_url: 'https://www.youtube.com/watch?v=madeUp',
  lesson_notes: `## How the counter helps Bola\n\n![x](https://image.pollinations.ai/x)\n\`\`\`python\nsold = 3\n\`\`\`\n${'The counter keeps one number for Bola. '.repeat(50)}`,
  content_layout: [
    { type: 'lottie', keyword: 'code' }, { type: 'quote', content: 'Code is art', author: 'Somebody Famous' },
    { type: 'text', content: '"You gave me the wrong change!" Bola looks at the empty biscuit tin.' },
    { type: 'illustration', layout: 'steps', items: [{ icon: '🍪', label: 'Sell one', definition: 'Bola gives one out.' }, { icon: 'star', label: 'Add one', value: 'The number goes up.' }] },
    { type: 'code', language: 'python', content: 'sold = 3\nsold = sold + 1\nprint(sold)' },
    quiz('What does Bola see?'), quiz('What does Bola see?'), quiz('Which line adds one?', { correctAnswer: 'B' }), quiz('What if sold starts at 5?', { options: ['A. 6', 'B. 7', 'C. 8', 'D. 9'], correctAnswer: 0 }),
    { type: 'chart', data: [30, 65], labels: ['Label 1', 'Label 2'] },
  ],
};

describe('writing one lesson', () => {
  it('takes out decoration, made-up sayings, made-up videos and empty parts', () => {
    const { data, problems } = tidyLesson(good);
    expect(problems).toEqual([]);
    expect(data.content_layout.map((block: any) => block.type)).toEqual(['text', 'illustration', 'code', 'quiz', 'quiz', 'quiz']);
    expect(data.video_url).toBeNull();
    expect(data.lesson_notes).not.toContain('pollinations');
    expect(data.content_layout[1].items).toEqual([{ icon: '🍪', label: 'Sell one', value: 'Bola gives one out.' }, { label: 'Add one', value: 'The number goes up.' }]);
  });
  it('does not repeat the class example, and asks for a second one', () => {
    const again = tidyLesson(good, { guided: { code: 'sold = 3\nsold = sold+1\nprint(sold)  # shows it' } });
    expect(again.data.content_layout.some((block: any) => block.type === 'code')).toBe(false);
    expect(again.problems.join(' ')).toContain('second finished example');
    expect(tidyLesson(good, { guided: { code: 'print(1)' } }).problems).toEqual([expect.stringContaining('Before the second example')]);
  });
  it('keeps the right answer right while moving it about', () => {
    const quizzes = tidyLesson(good).data.content_layout.filter((block: any) => block.type === 'quiz');
    expect(quizzes.map((block: any) => block.options[block.correctAnswer])).toEqual(['4', '4', '6']);
    expect(new Set(quizzes.map((block: any) => block.correctAnswer)).size).toBe(3);
  });
  it('sends back a lesson whose notes or questions are about something else', () => {
    const wrong = tidyLesson({ ...good, content_layout: good.content_layout.map((block: any) => (block.type === 'quiz' ? { ...block, question: `${block.question}`.replace('Bola', 'one'), explanation: '' } : block)) });
    expect(notesProblems('Data moves the world. '.repeat(100), { who: 'Bola', grade: 'JSS 1', code: true }).join(' ')).toMatch(/another story.*code box/);
    expect(notesProblems(tidyLesson(good).data.lesson_notes, { who: 'Bola', grade: 'JSS 1', code: true })).toEqual([]);
    expect(wrong.problems.join(' ')).toMatch(/explanation/);
    expect(tidyLesson({ title: 'x' }).problems.length).toBeGreaterThan(3);
  });
  it('asks for the story first and keeps the class guide as the example', () => {
    const ask = { topic: 'Lists', grade: 'JSS 1', minutes: 60, mode: 'academic' as const, lessonType: 'workshop', context: '' };
    expect(lessonWritingPrompt(ask)).toContain(placeFor('Lists'));
    const guided = lessonWritingPrompt({ ...ask, guided: { code: 'print(1)' }, context: 'LESSON GUIDE. The class makes a queue.' });
    expect(guided).toContain('Use exactly that example');
    expect(guided).toContain('DO NOT write that activity');
    expect(lessonWritingPrompt({ ...ask, grade: 'Basic 2' })).toContain('Scratch blocks only');
    expect(new Set(['Loops', 'Lists', 'Files', 'Functions', 'Inputs'].map((topic, week) => placeFor(topic, week))).size).toBeGreaterThan(3);
  });
  it('puts the class activity after the opening, not before it', () => {
    const layout = joinGuide(tidyLesson(good).data.content_layout, [{ type: 'activity', title: 'From the guide' }]);
    expect(layout.map((block) => block.type).slice(0, 4)).toEqual(['text', 'illustration', 'activity', 'code']);
  });
  it('hands the same story to the cards, slides, assignment and project', () => {
    const words = lessonForWriter({ ...tidyLesson(good).data, metadata: { story: good.story } });
    for (const part of ['Bola', 'a sales counter', 'sold = sold + 1', 'Which line adds one?', 'The number goes up.']) expect(words).toContain(part);
  });
  it('shows an older lesson without its decoration and leaves a teacher\'s lesson alone', () => {
    const old = [{ type: 'lottie' }, { type: 'motion-graphics', title: 'How it moves', config: { labels: ['Sensor', 'Screen'] } }, { type: 'illustration', items: [{ label: 'A', definition: 'Seen now' }] }];
    const seen = lessonToRead(old, { source: 'lesson-plan-bulk' });
    expect(seen.map((block) => block.type)).toEqual(['illustration', 'illustration']);
    expect(pictureItems(seen[1])[0].value).toBe('Seen now');
    expect(lessonToRead(old, { source: 'curriculum' })).toHaveLength(3);
  });
});
