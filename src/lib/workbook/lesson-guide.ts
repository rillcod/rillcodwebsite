/**
 * One guide for one lesson, used everywhere the lesson appears: the teacher's scheme of work and
 * register, the activity book, home practice, and the lessons and assignments written online.
 * The class plan decides the topic, the points and the class task. This says how to teach it.
 */
import { schemeWeeks, type SchemeWeek, type TermScheme } from '@/lib/academic/term-scheme';
import { courseFamily, ideaFor } from '@/lib/practice/code-questions';
import { classLevel, lessonLevels } from '@/lib/practice/steps';
import { activityFor, aiTask, filmTask, freshActivity, mixed, writtenActivity, type Activity } from './activities';
import { codeLines, lineMeaning } from './guided';
import { ANY_WORK, PUT_RIGHT } from './put-right';

type Lesson = Pick<SchemeWeek, 'topic' | 'points' | 'page'>;
/** The class and the course. The course decides what kind of work it is. */
export type Place = Partial<Pick<TermScheme, 'className' | 'courseTitle'>>;

function wantedFor(week: Lesson, { className = '', courseTitle = '' }: Place): Activity {
  const { level } = classLevel(className);
  const film = /\bfilm\b/i.test(courseTitle) ? filmTask(week.topic) : null;
  return film ?? aiTask(week.topic) ?? activityFor(ideaFor({ ...week, course: courseTitle }, level), level, { topic: week.topic, course: courseTitle });
}
/** The next lesson's work, given what this class has already done. `used` is added to. */
export function nextActivity(week: Lesson, place: Place, used: Activity[]): Activity {
  const activity = week.page ? writtenActivity(week.page) : freshActivity(wantedFor(week, place), used);
  used.push(activity);
  return activity;
}

/** Words that say a lesson really is about code. "Making Lists" in Microsoft Word is not a Python list. */
const CODE = /\b(cod(e|es|ing)|program\w*|develop\w*|innovat\w*|robot\w*|python|scratch|html|css|javascript|sprites?|blocks?|variables?|loops?|functions?|algorithms?|debug\w*|apps?|website|chatbots?)\b/i;
/**
 * Lessons whose page would not be about them: the same page again, or a general one. Coding lessons
 * and film lessons have their own handmade pages.
 */
export function lessonsWithoutPage<T extends Lesson & Pick<SchemeWeek, 'kind'>>(weeks: readonly T[], place: Place): T[] {
  const used: Activity[] = [];
  return weeks.filter((week) => {
    if (week.kind !== 'lesson') return false;
    const seen = used.length;
    const activity = nextActivity(week, place, used);
    if (week.page || (/\bfilm\b/i.test(place.courseTitle ?? '') && filmTask(week.topic))) return false;
    const about = `${place.courseTitle ?? ''} ${week.topic} ${week.points.join(' ')}`;
    return !activity.guide || (!courseFamily(place.courseTitle) && !CODE.test(about)) || used.slice(0, seen).some((item) => item.title === activity.title);
  });
}

type Around = Place & Partial<Pick<TermScheme, 'weeks' | 'carriedIn'>>;
/** What this class makes in this lesson. With the whole scheme, a second lesson on one idea goes further. */
export function lessonActivity(week: Lesson & { week?: number }, around: Around = {}): Activity {
  const used: Activity[] = [];
  const at = around.weeks?.find((item) => item.week === week.week && item.topic === week.topic);
  if (at) {
    for (const item of around.carriedIn ?? []) if (!item.taught) nextActivity({ topic: item.topic, points: [], page: item.page }, around, used);
    for (const item of around.weeks!) {
      if (item === at) break;
      if (item.kind === 'lesson' && !item.carried) nextActivity(item, around, used);
    }
  }
  return nextActivity(week, around, used);
}

/** The project this term's lessons lead to. */
export const termProject = (weeks: ReadonlyArray<Pick<SchemeWeek, 'kind' | 'topic'>> = []): string =>
  [...weeks].reverse().find((week) => week.kind === 'project' || /\bprojects?\b/i.test(week.topic))?.topic ?? '';

/** "Files: Make a Savings Book That Remembers" with its own class task ends with that savings book, not with the page's own exercise. */
export function lessonEnd(week: { topic: string; task?: string }, activity: Activity): string {
  const made = /\blevel\s*2\b/i.test(week.task ?? '') && /:\s*(?:make|build)\s+((?:an?|my|our|the)\s.+)$/i.exec(week.topic)?.[1];
  if (!made) return activity.end;
  const plain = made.replace(/\b(?!AI\b)[A-Z]/g, (letter) => letter.toLowerCase()).replace(/^my\b/, 'your').replace(/^our\b/, 'your');
  return `${plain[0].toUpperCase()}${plain.slice(1)}.`;
}

export type GuideStep = { minutes: number; title: string; words: string; code?: string; shows?: string; answer?: string; lines?: Array<[string, string]> };
export type LessonGuide = { title: string; end: string; why?: string; use?: string; project: string; steps: GuideStep[]; one: string; two: string; stuck?: string };

/** One hour, in the order of the learner's own page, with the answers. */
export function lessonGuide(week: SchemeWeek, around: Around = {}): LessonGuide {
  const activity = lessonActivity(week, around);
  const { guide } = activity;
  const second = !!guide && activity.title === guide.next?.title;
  const before = (around.weeks ?? []).filter((item) => item.kind === 'lesson' && !item.carried && item.week < week.week).at(-1);
  const levels = lessonLevels(week.task, around.className ?? '', around.courseTitle);
  const written = /\blevel\s*2\b/i.test(week.task ?? '');
  const task = written ? '' : week.task ?? '';
  const { mixed: mixedClass } = classLevel(around.className ?? '');
  const wrong = activity.wrong ?? PUT_RIGHT[activity.title] ?? ANY_WORK;
  const steps: GuideStep[] = [{ minutes: 5, title: 'Start', words: `${before ? `Ask two learners what they remember about ${before.topic}. ` : ''}Then say what they will have at the end of today.` }];
  if (guide && second) {
    const next = guide.next!;
    steps.push(
      { minutes: 10, title: 'Show the goal', words: `${next.goal} Do not show the code yet. Ask how they would do it.`, shows: next.shows },
      { minutes: 20, title: 'Put the lines in order', words: 'They number the mixed lines, write them in order and run them. Another order is right if it shows the same.', code: next.lines.join('\n') },
      { minutes: 15, title: 'Make it yours', words: next.mine },
    );
  } else if (guide) {
    steps.push(
      { minutes: 10, title: 'See it work', words: `${guide.start} Ask what each line does before you tell them.`, code: guide.code, shows: guide.shows, lines: codeLines(guide.code).map((line) => [line.trim(), lineMeaning(line)]) },
      { minutes: 10, title: 'Change it', words: guide.change[0], answer: guide.change[1] },
      { minutes: 10, title: 'Add to it', words: guide.add[0], code: guide.add[2] },
      { minutes: 15, title: 'Make it yours', words: `They choose one: ${guide.yours.choices.join(', ')}. For example:`, code: guide.yours.sample },
    );
  } else {
    steps.push(
      { minutes: 10, title: 'Put a poor one right', words: `Read this out: ${wrong.story} “${wrong.bad}” Ask the class to make it better. Good answers:`, lines: wrong.fix },
      { minutes: 35, title: activity.title, words: `${activity.ask} Do the first one together on the board.`, shows: activity.see },
    );
  }
  steps.push({ minutes: 10, title: 'Test and show', words: guide && !second ? 'They swap with a partner and try these. Then tick the books.' : 'They swap with a partner and say one good thing and one thing to change. Then tick the books.', ...(guide && !second && { lines: guide.tests }) });
  return {
    title: activity.title, end: lessonEnd(week, activity), why: activity.why, use: activity.use, project: termProject(around.weeks), steps, stuck: second ? undefined : guide?.stuck,
    one: written ? levels.one : guide ? `Do ${second ? 'step 1' : 'steps 1 to 3'} with help.${mixedClass ? ' Basic 1 stops after step 2.' : ''}` : levels.one,
    two: written ? levels.two : `Do every step alone.${task ? ` Then do the class task: ${task}` : ' Then help a partner without giving the answer.'}`,
  };
}

/** The same guide as plain text, for the writer of online lessons, slides and assignments. */
export function guideForWriter(week: SchemeWeek, around: Around = {}): string {
  const guide = lessonGuide(week, around);
  return [
    'LESSON GUIDE. The class already has this in its activity book and the teacher teaches from it. Use the same goal, the same example and the same order, so the online work matches the lesson.',
    `At the end each learner has: ${guide.end}`,
    guide.why ? `Why it matters: ${guide.why}` : '',
    guide.project && guide.use ? `Term project: ${guide.project}. What this lesson gives it: ${guide.use}.` : '',
    ...guide.steps.slice(1).map((step, index) => [`Step ${index + 1}, ${step.title}: ${step.words}`, step.code, step.shows && `It shows: ${step.shows}`, step.answer && `Answer: ${step.answer}`].filter(Boolean).join('\n')),
    guide.stuck ? `If they are stuck: ${guide.stuck}` : '',
    ...guide.steps.flatMap((step) => (step.title === 'Test and show' && step.lines ? [`Tests: ${step.lines.map(([tried, should]) => `${tried}: ${should}`).join('. ')}`] : [])),
    'Every task must start from a working example, change one thing, add one thing, then let the learner choose what their own version is about. Never ask for something general such as "write a program about yourself" with no example. Each question needs one clear answer that a teacher can mark.',
  ].filter(Boolean).join('\n');
}

/** The guide for one week of a saved class plan. Null for tests, projects and weeks with no topic. */
export function planWeekGuide(plan: { plan_data?: unknown; classes?: { name?: string | null } | null; courses?: { title?: string | null } | null }, weekNumber: number) {
  const weeks = schemeWeeks(plan.plan_data, null);
  const week = weeks.find((item) => item.week === Number(weekNumber));
  if (week?.kind !== 'lesson') return null;
  const around: Around = { className: plan.classes?.name ?? '', courseTitle: plan.courses?.title ?? '', weeks };
  return { text: guideForWriter(week, around), blocks: lessonBlocks(week, around) };
}
/** The class's own plan for the week first, then the guide, for the writer. */
export const withGuide = (anchor: string | undefined, guide: { text: string } | null): string | undefined =>
  [anchor, guide?.text].filter(Boolean).join('\n\n') || undefined;

/** The start of an online lesson: the same work as the book page, without the answers. */
export function lessonBlocks(week: SchemeWeek, around: Around = {}): Array<Record<string, unknown>> {
  const activity = lessonActivity(week, around);
  const { guide } = activity;
  const wrong = activity.wrong ?? PUT_RIGHT[activity.title] ?? ANY_WORK;
  const project = activity.use ? ` For our project: ${activity.use}.` : '';
  const instructions = `At the end you will have: ${activity.end} ${activity.why ?? ''}${project}`.trim();
  if (!guide) return [{ type: 'activity', title: activity.title, instructions, is_coding: false, steps: [`Put this right. ${wrong.story} “${wrong.bad}” ${wrong.fix.map(([ask]) => `${ask} ...`).join(' ')}`, activity.see && `Now read this example: ${activity.see}`, activity.ask, 'Let a partner see it. Change one thing they tell you.'].filter(Boolean) }];
  const scratch = /^(when|repeat|glide|define)\b/.test(guide.code), prompt = guide.code.startsWith('Make ');
  // The code opens ready to run beside the steps. Scratch is built from its blocks, and a prompt is typed to AI.
  const run = scratch || prompt ? { is_coding: false } : { is_coding: true, language: guide.code.startsWith('<') ? 'html' : 'python' };
  if (activity.title === guide.next?.title) {
    const lines = mixed(guide.next.lines).map((at) => guide.next!.lines[at]);
    return [{ type: 'activity', title: activity.title, instructions, ...run, ...(run.is_coding && { initialCode: lines.join('\n') }), steps: [
      run.is_coding ? 'The lines in the code box are mixed up. Read them all first.' : `These blocks are mixed up: ${lines.map((item) => item.trim()).join('; ')}.`, `Put them in order. They must show: ${guide.next.shows.replace(/\n/g, ', ')}`, `Make it yours. ${guide.next.mine}`] }];
  }
  const example = scratch ? [{ type: 'scratch', projectId: '', instructions: `${guide.start} It shows: ${guide.shows}`, blocks: codeLines(guide.code) }]
    : prompt ? [{ type: 'code', language: 'text', content: guide.code }] : [];
  return [...example, { type: 'activity', title: activity.title, instructions, ...run, ...(run.is_coding && { initialCode: guide.code }), steps: [
    `See it work. ${guide.start} It shows: ${guide.shows.replace(/\n/g, ', ')}`, `Change it. ${guide.change[0]}`, `Add to it. ${guide.add[0]} Fill in the blanks:\n${guide.add[1]}`, `Make it yours. Choose one: ${guide.yours.choices.join(', ')}. Fill in the blanks:\n${guide.yours.frame}`, `Test it. ${guide.tests.map(([tried, should]) => `${tried}: ${should}`).join('. ')}.`] }];
}
