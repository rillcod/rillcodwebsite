import { generateTextFreeFirst } from '@/lib/ai/text-free-first';
import { cbtKeyPlaces, isManualCbtQuestion, type CbtGradeQuestion } from './grading';
import { normalizeCbtOptions } from './print-utils';
import { answersLookUnchosen, askAboutAnswers } from './question-check';

export type AskedQuestion = CbtGradeQuestion & { question_text?: string | null };
type Ask = (system: string, user: string) => Promise<string | null>;

const AT_ONCE = 15;
/** Only somebody who was in the lesson can answer these. */
const ABOUT_THE_LESSON = /\b(lesson|week|unit|module)\s*\d|\bin (this|our|the) (lesson|class|course)\b|\bintroduced\b|\bwe (learnt|learned|studied|treated)\b/i;
const SYSTEM = [
  'You are a careful examiner for computer lessons in Nigerian schools (Scratch, Python, HTML, CSS, AI).',
  'Work out the answer to every question by yourself. Run code in your head, line by line.',
  'Code may have lost its line breaks; read it as the learner was meant to see it.',
  'Give the number of the one right choice. If no choice is right, if two are right, or if it depends on a lesson you have not seen, give 0.',
  'Return only JSON: {"answers":[{"q":1,"choice":2}]}',
].join('\n');

const freeAi: Ask = async (system, user) => (await generateTextFreeFirst(system, user, true, { maxOutputTokens: 6000, temperature: 0, minLength: 10 }).catch(() => null))?.text ?? null;

/** Reads {"answers":[{q,choice}]} out of what the AI wrote. */
export function readChoices(text: string | null): Map<number, number> {
  const out = new Map<number, number>();
  const body = /\{[\s\S]*\}/.exec(text ?? '')?.[0];
  if (!body) return out;
  try {
    for (const one of JSON.parse(body).answers ?? []) if (Number.isInteger(one?.q) && Number.isInteger(one?.choice)) out.set(one.q, one.choice);
  } catch { /* An answer that cannot be read is no opinion. */ }
  return out;
}

/**
 * What the right answer is, worked out without showing the saved one. Each question is asked twice, the second time
 * with its choices turned round, so an AI that only likes the first choice disagrees with itself.
 * Only an answer given both times comes back. A question missing from the list means "not sure".
 */
export async function secondOpinion(questions: AskedQuestion[], ask: Ask = freeAi): Promise<Map<string, number>> {
  const choose = questions.map((q) => ({ q, options: normalizeCbtOptions(q.options, q.question_type) })).filter(({ q, options }) => !isManualCbtQuestion(q) && options.length >= 2 && !ABOUT_THE_LESSON.test(String(q.question_text ?? '')));
  const sure = new Map<string, number>();
  const parts: Array<typeof choose> = [];
  for (let i = 0; i < choose.length; i += AT_ONCE) parts.push(choose.slice(i, i + AT_ONCE));
  await Promise.all(parts.map(async (part) => {
    const paper = (turned: boolean) => part.map(({ q, options }, i) => `Question ${i + 1}: ${String(q.question_text ?? '').trim()}\n${(turned ? [...options].reverse() : options).map((option, n) => `${n + 1}) ${option}`).join('\n')}`).join('\n\n');
    const [once, again] = (await Promise.all([ask(SYSTEM, paper(false)), ask(SYSTEM, paper(true))])).map(readChoices);
    part.forEach(({ q, options }, i) => {
      const first = (once.get(i + 1) ?? 0) - 1, second = options.length - (again.get(i + 1) ?? 0);
      if (first >= 0 && first < options.length && first === second) sure.set(q.id, first);
    });
  }));
  return sure;
}

export type Doubt = { id: string; number: number; saved: string; says: string };

/** Questions where the saved answer is not the one that was worked out. */
export function doubtsAbout(questions: AskedQuestion[], opinion: ReadonlyMap<string, number>): Doubt[] {
  return questions.flatMap((q, i) => {
    const place = opinion.get(q.id), options = normalizeCbtOptions(q.options, q.question_type);
    if (place === undefined || cbtKeyPlaces(q, options).includes(place)) return [];
    return [{ id: q.id, number: i + 1, saved: String(q.correct_answer ?? '').trim(), says: options[place] }];
  });
}

/** Before learners meet an exam: what a person should look at, in plain words, or null when all is well. */
export async function askBeforeOpening(questions: AskedQuestion[], ask: Ask = freeAi, patience = 25_000): Promise<string | null> {
  const paper = questions.map((q, i) => ({ ...q, id: q.id || `new-${i}` }));
  const opinion = await Promise.race([secondOpinion(paper, ask), new Promise<Map<string, number>>((done) => setTimeout(() => done(new Map()), patience))]);
  const found = doubtsAbout(paper, opinion), cut = (text: string) => (text.length > 60 ? `${text.slice(0, 60)}…` : text);
  if (found.length) {
    const lines = found.slice(0, 6).map((d) => `Question ${d.number}: saved answer "${cut(d.saved)}", but it looks like "${cut(d.says)}".`);
    return ['Some saved answers look wrong.', ...lines, ...(found.length > 6 ? [`And ${found.length - 6} more.`] : []), 'Have you checked them?'].join('\n');
  }
  const same = answersLookUnchosen(paper);
  // All the answers in one place is only a worry when they could not be worked out.
  return same && opinion.size < same.all * 0.8 ? askAboutAnswers(same) : null;
}
