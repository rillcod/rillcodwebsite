import { isCbtQuestionExcluded, isCbtQuestionAwardAll, isManualCbtQuestion, type CbtGradeQuestion } from '@/lib/cbt/grading';
import { parseEssayAnswer } from '@/lib/cbt/essay-attachments';

export type MarkingQuestion = CbtGradeQuestion & { question_text?: string | null; order_index?: number | null };
export type MarkingPaper = {
  id: string;
  name: string;
  answers: Record<string, unknown>;
  manual_scores: Record<string, number | null>;
  grading_version: number;
};
/** What the teacher typed: paper id, then question id. Empty text means not marked yet. */
export type TypedMarks = Record<string, Record<string, string>>;

/** The questions a person must mark, in the order they were printed. */
export function questionsToMark(questions: MarkingQuestion[]): MarkingQuestion[] {
  return questions
    .filter((q) => isManualCbtQuestion(q) && !isCbtQuestionExcluded(q) && !isCbtQuestionAwardAll(q))
    .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
}

export function leftBlank(paper: MarkingPaper, questionId: string): boolean {
  const answer = parseEssayAnswer(paper.answers?.[questionId] as string | null | undefined);
  return !answer.text.trim() && answer.attachments.length === 0;
}

/** The mark on screen: what was typed, else what was saved, else 0 when nothing was written. */
export function shownMark(paper: MarkingPaper, questionId: string, typed: TypedMarks): string {
  const own = typed[paper.id]?.[questionId];
  if (own !== undefined) return own;
  const saved = paper.manual_scores?.[questionId];
  if (saved !== null && saved !== undefined) return String(saved);
  return leftBlank(paper, questionId) ? '0' : '';
}

export function markError(value: string, max: number): string | null {
  if (!value.trim()) return null;
  const mark = Number(value);
  if (!Number.isFinite(mark) || mark < 0) return 'Use a number.';
  return mark > max ? `The most is ${max}.` : null;
}

/** All marks for one paper, ready to save, or null when this question changed nothing on it. */
export function marksToSave(paper: MarkingPaper, question: MarkingQuestion, typed: TypedMarks): Record<string, number | null> | null {
  const value = shownMark(paper, question.id, typed);
  if (!value.trim() || markError(value, Number(question.points ?? 0))) return null;
  const mark = Number(value);
  if (paper.manual_scores?.[question.id] === mark) return null;
  return { ...paper.manual_scores, [question.id]: mark };
}

/** Fair quick marks for a tap: none, half and full. */
export function quickMarks(max: number): number[] {
  return [...new Set([0, Math.round(max / 2), max])].sort((a, b) => a - b);
}
