/**
 * The one path every learner climbs: read it, find it, write it with help, then write alone.
 *
 * Basic 1 reads and finds. Writing starts in Basic 2, with one gap to fill, and gets harder from
 * there. The home game asks its questions in this order, the register shows the teacher where each
 * learner stands, and the curriculum writer orders its lessons the same way.
 */
import { parseGrade } from '@/lib/classes/naming';

export type PlayLevel = 'first' | 'young' | 'middle' | 'older';
export type Step = 0 | 1 | 2 | 3;
/** What the game should ask this learner today. */
export type Path = { level: PlayLevel; writes: boolean; harder: boolean };

export function playLevel(grade: string | null | undefined): PlayLevel {
  const at = parseGrade(grade);
  if (!at) return /nursery|kg|kindergarten|reception/i.test(grade ?? '') ? 'first' : 'middle';
  if (/^(JS|JSS|SS|SSS)$/i.test(at.lvl)) return 'older';
  if (/^nursery$/i.test(at.lvl) || at.n <= 1) return 'first';
  return at.n <= 3 ? 'young' : 'middle';
}

/** From the class's own name. A class that starts at Basic 1 but goes further is mixed: only the older ones write. */
export function classLevel(className: string): { level: PlayLevel; mixed: boolean } {
  const [, name, from, to] = /\b(nursery|basic|jss?|sss?)\s*(\d)(?:\s*[-–]\s*(\d))?/i.exec(className) ?? [];
  const level = playLevel(name ? `${name} ${from}` : null);
  return level === 'first' && Number(to) > 1 ? { level: 'young', mixed: true } : { level, mixed: false };
}

/** `history` is the step reached in each past week, newest first. Two weeks agree before anything changes. */
export function pathFor(grade: string | null | undefined, history: readonly number[]): Path {
  const level = playLevel(grade);
  const two = history.slice(0, 2);
  const both = (test: (step: number) => boolean) => two.length === 2 && two.every(test);
  return {
    level,
    writes: level !== 'first' && !both((step) => step < 2),
    harder: level !== 'first' && both((step) => step === 3),
  };
}

/** Where a learner stands: reached in two of their last three weeks, so one lucky game does not count. */
export function heldStep(history: readonly number[]): Step | null {
  const recent = history.slice(0, 3).sort((a, b) => b - a);
  return (recent[1] ?? recent[0] ?? null) as Step | null;
}

export const STEP_WORDS: Record<Step, string> = { 0: 'starting', 1: 'reads it', 2: 'finds it', 3: 'writes with help' };

/** The step to work on next. 4 is writing alone, or for Basic 1 building with ready-made blocks. */
export const nextStep = (grade: string | null | undefined, step: Step): 1 | 2 | 3 | 4 =>
  (playLevel(grade) === 'first' && step >= 2 ? 4 : step + 1) as 1 | 2 | 3 | 4;

/**
 * Level 1 is still climbing: read, find, fill the gap with help. Level 2 can do that and makes it alone,
 * or takes the harder task. Same topic, same hour. It takes two good weeks of the last three to be
 * suggested for Level 2, and nobody is kept in Level 1 once they show it.
 */
export const levelOf = (grade: string | null | undefined, history: readonly number[]): 1 | 2 =>
  history.slice(0, 3).filter((step) => step >= (playLevel(grade) === 'first' ? 2 : 3)).length >= 2 ? 2 : 1;

/**
 * How one lesson is taught at two levels: the same topic, in the same hour. A task written with its
 * own levels is used as it is. Any other lesson follows the path.
 */
export function lessonLevels(task: string | undefined, className: string, course = ''): { one: string; two: string } {
  const own = /\blevel\s*1\b\s*[:.–-]?\s*([\s\S]+?)\s*\blevel\s*2\b\s*[:.–-]?\s*([\s\S]+)/i.exec(task ?? '');
  if (own) return { one: own[1], two: own[2] };
  const { level, mixed } = classLevel(className);
  if (level === 'first') return { one: 'Read the new block aloud and find it on the screen. Then move ready-made blocks with help.', two: 'Do the class task alone with ready-made blocks. Then say what each block does.' };
  const part = /\bscratch\b/i.test(course) ? 'block' : level === 'older' || /\bpython\b/i.test(course) ? 'line of code' : 'block';
  return {
    one: `Read the new ${part} aloud and say what it does. Find it among three. Then finish a half-made copy of the class task, with help.${mixed ? ' Basic 1 stops at finding it and moves ready-made blocks.' : ''}`,
    two: 'Make the class task alone from an empty page. Then add one new idea and explain it to a partner.',
  };
}

const START_WITH: Record<1 | 2 | 3 | 4, string> = {
  1: 'Read one block or line aloud together and say what it does.',
  2: 'Show three blocks or lines and ask which one does the job.',
  3: 'Leave one gap in the code and fill it in together.',
  4: 'They are ready to make one small thing without help.',
};
/** One thing to start the lesson with: the step most of the class needs. A tie goes to the lower step. */
export function startWith(next: ReadonlyArray<1 | 2 | 3 | 4>): string | null {
  if (!next.length) return null;
  const count = (step: number) => next.filter((item) => item === step).length;
  return START_WITH[([1, 2, 3, 4] as const).reduce((best, step) => (count(step) > count(best) ? step : best))];
}

/** For the curriculum writer. */
export const STEPS_RULE =
  'Every new idea climbs in this order: learners read it and say what it does, then find it among others, then write it with help by filling a gap, then write it alone. Basic 1 only reads, finds and moves ready-made blocks. Writing with help starts in Basic 2 and gets harder each year. Never ask learners to write something they have not first read and found.';
