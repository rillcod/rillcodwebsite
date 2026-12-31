import { cbtKeyPlaces, getCbtQuestionKeyPolicy, isManualCbtQuestion, type CbtGradeQuestion } from './grading';
import { normalizeCbtOptions } from './print-utils';

/** Lines that look like questions but cannot be answered. Each one steals marks from every learner. */
type Written = { question_text?: unknown; question_type?: unknown; options?: unknown };

const ORDER = /^(please\s+)?(answer|attempt)\s+(all|any|every|only|both|the following|(any\s+)?(one|two|three|four|five|six|\d+))\b[^?]*$/i;
const LABEL = /^(section|part)\s+([a-z]|\d+|[ivx]+)\b[^?]*$|^(instructions?|theory|objectives?|practical)( questions?| section)?\s*[:.]?$/i;

/** "Answer all questions." is an instruction on the paper, not a question. */
export function isOnlyHeading(question: Written): boolean {
  const text = String(question.question_text ?? '').replace(/[*_#>`]/g, '').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 90) return false;
  return ORDER.test(text) || LABEL.test(text);
}

/** Old stand-in questions the system wrote when the AI gave too few. */
export function isFiller(question: Written): boolean {
  const text = String(question.question_text ?? '').trim();
  if (/^question \d+:.*choose the best answer\.?$/i.test(text)) return true;
  return Array.isArray(question.options) && question.options.length > 1
    && question.options.every((option) => /^option [a-f]$/i.test(String(option ?? '').trim()));
}

/** A plain sentence naming the first line that is not a real question, or null. */
export function questionProblem(questions: Written[]): string | null {
  for (const [index, question] of questions.entries()) {
    const text = String(question.question_text ?? '').trim();
    if (!text) return `Question ${index + 1} is empty. Write it or take it out.`;
    if (isOnlyHeading(question)) return `Question ${index + 1} says "${text.slice(0, 60)}". That is an instruction, not a question. Take it out, or write the real question.`;
    if (isFiller(question)) return `Question ${index + 1} has no real choices yet. Write them or take it out.`;
  }
  return null;
}

/** A guide that would fit any question helps nobody mark this one. */
export function isVagueGuide(guide: unknown): boolean {
  return !String(guide ?? '').trim() || /^award (full )?marks for accurate explanation, correct terminology/i.test(String(guide).trim());
}

const TASK = /^\(?[a-z0-9]?[.)]?\s*(define|state|give|list|explain|write|mention|describe|differentiate|discuss|outline|identify|compare|what (is|are)\b)/i;

/** A written question whose parts were read as choices: "Define X", "State four...", "Explain...". There is nothing to choose. */
export function isTaskList(question: Written): boolean {
  if (!Array.isArray(question.options) || question.options.length < 2) return false;
  const parts = question.options.map((option) => String(option ?? '').trim());
  return parts.filter((part) => TASK.test(part)).length >= Math.max(2, Math.ceil(parts.length * 0.75));
}

const short = (question: Written) => String(question.question_text ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
const several = (places: number[]) => `Question${places.length === 1 ? '' : 's'} ${places.slice(0, 8).join(', ')}${places.length > 8 ? ` and ${places.length - 8} more` : ''}`;

/** What stops an exam from being opened to learners. A draft may still be unfinished. */
export function openProblem(questions: (Written & CbtGradeQuestion)[]): string | null {
  if (!questions.length) return 'This exam has no questions yet.';
  const heading = questionProblem(questions);
  if (heading) return heading;
  const open: number[] = [];
  for (const [index, question] of questions.entries()) {
    if (isManualCbtQuestion(question) || ['award_all', 'exclude'].includes(getCbtQuestionKeyPolicy(question).mode ?? '')) continue;
    if (isTaskList(question)) return `Question ${index + 1} ("${short(question)}") is a written question, but its parts are set as choices. Change it to a written question, or take it out.`;
    if (!cbtKeyPlaces(question).length) open.push(index + 1);
  }
  return open.length ? `${several(open)}: the right answer has not been chosen. Choose it before learners sit the exam.` : null;
}

/** The question the server asks before it opens such an exam. */
export const askAboutAnswers = (same: { place: string; same: number; all: number }) =>
  `In ${same.same} of ${same.all} questions the right answer is the ${same.place} choice. This happens when nobody has chosen the answers. Have you checked them?`;

/**
 * True when nearly every answer sits in the same place. That is what an exam looks like when nobody chose
 * the answers. It can also be real, so a person is asked and nothing is refused.
 */
export function answersLookUnchosen(questions: CbtGradeQuestion[]): { place: 'first' | 'last'; same: number; all: number } | null {
  const ends = { first: 0, last: 0 };
  let all = 0;
  for (const question of questions) {
    if (isManualCbtQuestion(question)) continue;
    const options = normalizeCbtOptions(question.options, question.question_type);
    if (options.length < 3) continue;
    const key = cbtKeyPlaces(question, options);
    all += 1;
    if (key.includes(0)) ends.first += 1; else if (key.includes(options.length - 1)) ends.last += 1;
  }
  const place = ends.first >= ends.last ? 'first' : 'last';
  return all >= 6 && ends[place] / all >= 0.8 ? { place, same: ends[place], all } : null;
}
