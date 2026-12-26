import { describe, expect, it } from 'vitest';
import { classQuestions, questionsFromCards } from './class-questions';

const poll = (status: string) => ({ id: 'p', question: 'What does a loop do?', status, options: [
  { id: 'b', option_text: 'Stops', order_index: 2, is_correct: false }, { id: 'a', option_text: 'Repeats', order_index: 1, is_correct: true },
] });
const answers = [{ poll_id: 'p', option_id: 'a', portal_user_id: 'me' }, { poll_id: 'p', option_id: 'b', portal_user_id: 'you' }];

describe('questions asked in a live class', () => {
  it('keeps the answer and the counts from learners until the teacher shows them', () => {
    const [open] = classQuestions([poll('live')], answers, { id: 'me', manager: false });
    expect(open.mine).toEqual(['a']);
    expect(open.answers).toBe(2);
    expect(open.options.every((option) => option.count === null && option.correct === null)).toBe(true);
    const [shown] = classQuestions([poll('closed')], answers, { id: 'me', manager: false });
    expect(shown.options.map((option) => [option.text, option.count, option.correct])).toEqual([['Repeats', 1, true], ['Stops', 1, false]]);
  });
  it('shows the teacher the counts at once and hides unasked questions from learners', () => {
    expect(classQuestions([poll('live')], answers, { id: 't', manager: true })[0].options[0].count).toBe(1);
    expect(classQuestions([poll('draft')], [], { id: 'me', manager: false })).toEqual([]);
  });
  it('makes ready questions from practice cards, with one right answer in each', () => {
    const cards = ['one', 'two', 'three', 'four'].map((word) => ({ front: `Which word is ${word}?`, back: word }));
    const ready = questionsFromCards(cards);
    expect(ready).toHaveLength(4);
    for (const [index, item] of ready.entries()) {
      expect(item.options.filter((option) => option.isCorrect).map((option) => option.text)).toEqual([cards[index].back]);
      expect(new Set(item.options.map((option) => option.text)).size).toBe(3);
    }
    expect(new Set(ready.map((item) => item.options.findIndex((option) => option.isCorrect))).size).toBe(3);
  });
  it('offers nothing when there are too few different answers', () => {
    expect(questionsFromCards([{ front: 'Is it true?', back: 'Yes' }, { front: 'Is this true?', back: 'yes' }, { front: 'And this?', back: 'No' }])).toEqual([]);
  });
});
