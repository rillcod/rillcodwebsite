/**
 * What the system can decide about a team's step by itself. A step opens the next one only when the words are
 * the team's own and the lesson that goes with it has been reached. Anything doubtful waits for the teacher.
 */
import { answersFor, currentStep, isReady } from './team-work';
import { readProgress, TEAM_KINDS, type TeamProgress } from './teams';

const plain = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const PLAIN_WORD = /[aeiouyàáèéìíòóùúẹọ]/i;
/** Letters pressed at random: no vowel, one letter again and again, or a run along the keyboard. */
const nonsense = (word: string) => /\p{L}/u.test(word) && word.length > 3 && (!PLAIN_WORD.test(word) || /(.)\1{2}/.test(word) || /[bcdfghjklmnpqrstvwxz]{6}/i.test(word) || /asdf|sdfg|qwer|wert|zxcv|hjkl|fghj/i.test(word));
const NOTHING = /^(nothing|none|no one|nobody)$/;

/** The first answer that is not real work yet, and what to say about it. Null when all are fine. */
export function weakAnswer(progress: TeamProgress, others: readonly unknown[] = []): { ask: string; say: string } | null {
  const step = currentStep(progress) ?? '';
  // What they wrote for the steps before this one, and what the other teams wrote for this question.
  const before = new Set(progress.done.flatMap((key) => Object.values(progress.work?.[key] ?? {})).map(plain));
  const seen = new Set<string>();
  for (const item of answersFor(progress)) {
    if (item.number || item.pick?.includes(item.answer)) continue;
    const words = plain(item.answer);
    const parts = words.split(' ');
    const copied = words.length > 14 && others.some((other) => { const theirs = readProgress(other).work?.[step]?.[item.key]; return theirs && plain(theirs) === words; });
    const say = words === plain(item.hint) ? 'This is our example. Write what your own team did.'
      : words === plain(item.ask) || words === plain(item.think) ? 'That is the question. Write your answer to it.'
      : copied ? 'Another team wrote exactly this. Write it in your own words.'
      : words.length > 14 && before.has(words) ? 'You wrote this for a step before. Write what you did this time.'
      : parts.filter(nonsense).length * 2 >= parts.length ? 'We cannot read this. Write it in real words.'
      : NOTHING.test(words) ? ''
      : words.length < 6 || new Set(words.replace(/ /g, '')).size < 4 ? 'Say a little more, so your teacher can see what you did.'
      : seen.has(words) ? 'You wrote the same words twice. Answer this one by itself.' : '';
    if (say) return { ask: item.ask, say };
    seen.add(words);
  }
  return null;
}

export type StepTiming = { next: { week: number } | null; stepWeek: Record<string, number>; due: string[] } | null;

/** Has the class reached the lesson this step goes with? Without a scheme there is nothing to wait for. */
export function lessonReached(step: string, lessons: StepTiming): boolean {
  if (!lessons || lessons.due.includes(step) || !lessons.stepWeek[step]) return true;
  return lessons.next !== null && lessons.stepWeek[step] <= lessons.next.week;
}

export type StepDecision = { open: true } | { open: false; say: string };
/** The last step is the show. People see it, so a teacher always closes it. */
export function decideStep(progress: TeamProgress, lessons: StepTiming, others: readonly unknown[] = [], day = ''): StepDecision {
  const step = currentStep(progress);
  if (!step || !isReady(progress)) return { open: false, say: 'Answer every question first.' };
  const weak = weakAnswer(progress, others);
  if (weak) return { open: false, say: `“${weak.ask}” ${weak.say}` };
  if (step === TEAM_KINDS[progress.kind].steps.at(-1)![0]) return { open: false, say: 'Well done. Show it to your teacher, who closes the last step.' };
  if (!lessonReached(step, lessons)) return { open: false, say: `Well done. The next step opens after the lesson of week ${lessons!.stepWeek[step]}.` };
  // Real work takes more than a few minutes, so the system opens one step in a day. A teacher can open more.
  if (day && progress.autoDay === day) return { open: false, say: 'Well done. You finished a step today already. Tap this again tomorrow, or ask your teacher to look now.' };
  return { open: true };
}
