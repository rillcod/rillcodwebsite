/**
 * Plain words for a learner's habits, always taken from that habit's own score.
 * No score recorded means no words: a report must never say homework was
 * "Always Submitted" when nobody recorded any homework.
 */

export type HabitField = 'participation_grade' | 'projects_grade' | 'homework_grade';

const HABIT_WORDS: Record<HabitField, Array<[number, string[]]>> = {
  participation_grade: [
    [85, ['Active Learner', 'Consistently Attentive', 'Shows Initiative']],
    [70, ['Improving Steadily', 'Asks Good Questions']],
    [50, ['Needs Encouragement', 'Helps Peers']],
    [0, ['Rarely Participates', 'Easily Distracted']],
  ],
  projects_grade: [
    [85, ['Strong Deliverables', 'Built & Deployed', 'Creative Solutions']],
    [70, ['Projects Complete', 'Mostly Complete', 'Creative Solutions']],
    [50, ['Partially Submitted', 'Requires Rework']],
    [0, ['Needs Improvement', 'Incomplete Labs']],
  ],
  homework_grade: [
    [85, ['Always Submitted', 'Consistently On-time', 'Improving Pattern']],
    [70, ['Above Average', 'Needs Catch-up']],
    [50, ['Partially Complete', 'Improving Pattern', 'Inconsistent Effort']],
    [0, ['Rarely Submitted', 'Below Expectation']],
  ],
};

/** Word choices for one habit at this score, best match first. */
export function habitWordChoices(field: HabitField, score: number): string[] {
  const value = Number.isFinite(score) ? score : 0;
  return (HABIT_WORDS[field].find(([from]) => value >= from) ?? HABIT_WORDS[field][HABIT_WORDS[field].length - 1])[1];
}

export interface HabitScores {
  classwork?: number | null;
  practical?: number | null;
  homework?: number | null;
}

/** Only the habits that have a recorded score. The others are left out entirely. */
export function habitWordsFromScores(scores: HabitScores): Partial<Record<HabitField, string>> {
  const out: Partial<Record<HabitField, string>> = {};
  if (scores.classwork != null) out.participation_grade = habitWordChoices('participation_grade', scores.classwork)[0];
  if (scores.practical != null) out.projects_grade = habitWordChoices('projects_grade', scores.practical)[0];
  if (scores.homework != null) out.homework_grade = habitWordChoices('homework_grade', scores.homework)[0];
  return out;
}
