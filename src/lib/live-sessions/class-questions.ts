/** What a class sees of a question asked in a live lesson, and the questions that can be asked without typing. */

export type ClassQuestion = {
  id: string;
  question: string;
  open: boolean;
  /** The choices this person has made. */
  mine: string[];
  /** How many people have answered. */
  answers: number;
  /** Counts and the right answer reach learners only when the teacher shows the answer. */
  options: Array<{ id: string; text: string; count: number | null; correct: boolean | null }>;
};

type PollRow = { id: string; question: string; status: string; options?: Array<{ id: string; option_text: string; order_index?: number | null; is_correct?: boolean | null }> | null };
type Answer = { poll_id: string; option_id: string; portal_user_id: string };

export function classQuestions(polls: PollRow[], answers: Answer[], viewer: { id: string; manager: boolean }): ClassQuestion[] {
  return polls
    .filter((poll) => viewer.manager || poll.status !== 'draft')
    .map((poll) => {
      const given = answers.filter((answer) => answer.poll_id === poll.id);
      const shown = viewer.manager || poll.status === 'closed';
      const options = [...(poll.options ?? [])].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
      const hasRight = options.some((option) => option.is_correct);
      return {
        id: poll.id,
        question: poll.question,
        open: poll.status === 'live',
        mine: given.filter((answer) => answer.portal_user_id === viewer.id).map((answer) => answer.option_id),
        answers: new Set(given.map((answer) => answer.portal_user_id)).size,
        options: options.map((option) => ({
          id: option.id,
          text: option.option_text,
          count: shown ? given.filter((answer) => answer.option_id === option.id).length : null,
          correct: shown && hasRight ? !!option.is_correct : null,
        })),
      };
    });
}

export type ReadyQuestion = { question: string; options: Array<{ text: string; isCorrect: boolean }> };

const tidy = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').trim();

/** The week's practice cards already hold a question and its answer. The other cards' answers are the wrong choices. */
export function questionsFromCards(cards: Array<{ front: unknown; back: unknown }>, limit = 8): ReadyQuestion[] {
  const seen = new Set<string>();
  const usable = cards
    .map((card) => ({ front: tidy(card.front), back: tidy(card.back) }))
    .filter(({ front, back }) => {
      const key = back.toLowerCase();
      if (front.length < 3 || front.length > 200 || !back || back.length > 120 || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  if (usable.length < 3) return [];
  return usable.slice(0, limit).map((card, index) => {
    const options = [1, 2].map((step) => ({ text: usable[(index + step) % usable.length].back, isCorrect: false }));
    // The right answer does not always sit in the same place.
    options.splice(index % 3, 0, { text: card.back, isCorrect: true });
    return { question: card.front, options };
  });
}
