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
