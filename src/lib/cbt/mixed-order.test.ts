import { describe, expect, it } from 'vitest';
import { gradeCbtSubmission } from './grading';
import { hasMixedOrder, mixForLearner } from './mixed-order';

const choice = (n: number, extra = {}) => ({
  id: `q${n}`, question_text: `What is ${n}?`, question_type: 'multiple_choice',
  options: [`right ${n}`, `wrong ${n}`, `other ${n}`, `last ${n}`], correct_answer: 'A', points: 5, order_index: n, metadata: null, ...extra,
});
const essay = (n: number) => ({ ...choice(n), question_type: 'essay', options: null, question_text: 'Explain a loop in your own words.' });
const paper = [...Array.from({ length: 12 }, (_, i) => choice(i + 1)), essay(13), essay(14)];
const ids = (list: Array<{ id: string }>) => list.map((q) => q.id).join();

describe('mixed question order', () => {
  it('is on only when the teacher chose it', () => {
    expect(hasMixedOrder({ mix_order: true })).toBe(true);
    for (const off of [null, {}, { mix_order: false }, 'x']) expect(hasMixedOrder(off)).toBe(false);
  });

  it('gives one learner the same order every time, whatever order the rows arrive in', () => {
    const first = mixForLearner(paper, 'exam', 'ada');
    expect(mixForLearner([...paper].reverse(), 'exam', 'ada')).toEqual(first);
  });

  it('gives different learners different orders and loses no question', () => {
    const orders = Array.from({ length: 30 }, (_, i) => mixForLearner(paper, 'exam', `learner-${i}`));
    expect(new Set(orders.map(ids)).size).toBe(30);
    for (const order of orders) {
      expect(order.map((q) => q.id).sort()).toEqual(paper.map((q) => q.id).sort());
      expect(order.map((q) => q.order_index)).toEqual(paper.map((_, i) => i + 1));
      expect(order.slice(12).every((q) => q.question_type === 'essay')).toBe(true);
    }
  });

  it('mixes options, but not ones that point at each other, nor True and False', () => {
    const all = choice(1, { options: ['Red', 'Blue', 'Green', 'All of the above'] });
    const both = choice(2, { options: ['Red', 'Blue', 'Both A and B', 'Green'] });
    const tf = choice(3, { question_type: 'true_false', options: ['True', 'False'] });
    let moved = 0;
    for (let i = 0; i < 20; i++) {
      const out = mixForLearner([all, both, tf, choice(4)], 'exam', `l${i}`);
      for (const q of [all, both, tf]) expect(out.find((o) => o.id === q.id)?.options).toEqual(q.options);
      if (String(out.find((o) => o.id === 'q4')?.options) !== String(choice(4).options)) moved++;
    }
    expect(moved).toBeGreaterThan(10);
  });

  it('keeps a question that points back right after the one before it', () => {
    const linked = paper.map((q, i) => (i === 5 ? { ...q, question_text: 'Use the table above. What is the total?' } : q));
    for (let i = 0; i < 20; i++) {
      const out = mixForLearner(linked, 'exam', `l${i}`);
      expect([out[4].id, out[5].id]).toEqual(['q5', 'q6']);
    }
  });

  it('does not change a mark: the right words are right wherever they were shown', () => {
    const exam = { passing_score: 50, metadata: null } as any;
    const objective = paper.slice(0, 12);
    const shown = mixForLearner(objective, 'exam', 'ada');
    const answers = Object.fromEntries(shown.map((q) => [q.id, (q.options as string[]).find((o) => o.startsWith('right'))]));
    expect(gradeCbtSubmission(exam, objective as any, answers as any).score).toBe(100);
    const firstShown = Object.fromEntries(shown.map((q) => [q.id, (q.options as string[])[0]]));
    expect(gradeCbtSubmission(exam, objective as any, firstShown as any).score).toBeLessThan(100);
  });
});
