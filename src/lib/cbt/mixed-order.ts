import { isObjectiveQuestion } from './print-utils';

/**
 * Each learner gets the same questions in a different order, worked out from who
 * they are and which exam it is. Nothing is stored, and coming back after a
 * break shows the very same order. Answers are saved by question and by the
 * words of the option, so marking is not touched.
 */
type MixQuestion = {
  id: string;
  question_text?: string | null;
  question_type?: string | null;
  options?: unknown;
  order_index?: number | null;
  points?: number | null;
};

export const hasMixedOrder = (metadata: unknown): boolean =>
  !!metadata && typeof metadata === 'object' && (metadata as Record<string, unknown>).mix_order === true;

/** Options such as "All of the above" or "Both A and B" only make sense where they were written. */
const POINTS_AT_OPTIONS = /\b(above|below|both|neither|none of|all of|options? [a-e]|[a-e] ?(,|and|&|or) ?[a-e])\b/i;
/** "Use the table above" or "in the previous question" needs the question before it to stay before it. */
const POINTS_AT_QUESTION = /\b(previous|preceding|last|next) question|\bquestions? (\d+|above|below)|\b(above|below)\b/i;

function randomFrom(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mixed<T>(items: T[], seed: string): T[] {
  const next = randomFrom(seed);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function mixForLearner<T extends MixQuestion>(questions: T[], examId: string, learnerId: string): T[] {
  const inOrder = [...questions].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
  const seed = `${examId}:${learnerId}`;

  const stay = new Set<number>();
  inOrder.forEach((question, i) => {
    if (!POINTS_AT_QUESTION.test(String(question.question_text ?? ''))) return;
    stay.add(i);
    if (i > 0) stay.add(i - 1);
  });

  // Choose-an-answer questions swap only among themselves, and so do written ones.
  const placed = [...inOrder];
  for (const objective of [true, false]) {
    const slots = inOrder.map((_, i) => i).filter((i) => !stay.has(i) && isObjectiveQuestion(inOrder[i]) === objective);
    mixed(slots, `${seed}:${objective}`).forEach((from, k) => { placed[slots[k]] = inOrder[from]; });
  }

  return placed.map((question, i) => {
    const { options } = question;
    const canMix = question.question_type === 'multiple_choice' && Array.isArray(options)
      && !options.some((option) => POINTS_AT_OPTIONS.test(typeof option === 'string' ? option : JSON.stringify(option)));
    return { ...question, order_index: i + 1, ...(canMix ? { options: mixed(options as unknown[], `${seed}:${question.id}`) } : {}) };
  });
}
