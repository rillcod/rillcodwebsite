/**
 * Finishing a lesson counts towards points, the class record and certificates, so the server decides it from
 * its own clock and what it saved while the lesson was open, never from what the phone says at the end.
 */
import { lessonSteps } from './lesson-steps';

export type Opened = { openedAt: string | null; percent: number } | null;

const wordsIn = (value: unknown): number =>
  typeof value === 'string' ? value.split(/\s+/).filter(Boolean).length
    : Array.isArray(value) ? value.reduce((sum: number, one) => sum + wordsIn(one), 0)
    : value && typeof value === 'object' ? wordsIn(Object.values(value)) : 0;

/** The shortest honest time: a quick reader, never less than two minutes and never more than eight. */
export const leastMinutes = (blocks: unknown, notes: unknown): number => Math.min(8, Math.max(2, Math.round((wordsIn(blocks) + wordsIn(notes)) / 200)));

/** Null when the lesson can be finished now; otherwise what the learner should do first. */
export function notYet(opened: Opened, lesson: { blocks: unknown; notes: unknown }, now: number): string | null {
  const start = opened?.openedAt ? Date.parse(opened.openedAt) : NaN;
  const minutes = leastMinutes(lesson.blocks, lesson.notes);
  if (!Number.isFinite(start)) return `Read the lesson first. You can finish it after about ${minutes} minutes.`;
  const left = Math.ceil(minutes - (now - start) / 60_000);
  if (left > 0) return `That was very fast. Go through the lesson again and finish it in ${left} minute${left === 1 ? '' : 's'}.`;
  const steps = Array.isArray(lesson.blocks) ? lessonSteps(lesson.blocks as Array<{ type?: unknown }>).length : 0;
  return steps >= 4 && (opened?.percent ?? 0) < 40 ? 'You jumped over some parts. Open each part of the lesson, then finish.' : null;
}
