/**
 * The curriculum for a school that puts every class in.
 *
 * Twelve separate year plans suit a club, where each year has its own teacher
 * time. A compulsory subject taught on one visit a week does not work like
 * that: the classes are taught in groups. These are the groups, on the same
 * bands the class lists use (Basic 1-3, Basic 4-6, JSS 1-3, SS 1-3), so a
 * proposal describes the classes the app will actually create.
 *
 * Each group has one plan per year it covers and works through them in turn. A
 * learner therefore meets a new plan every year and never the same one twice,
 * even though the whole group is taught together.
 *
 * Every plan can be taught on screen. Nothing here needs a kit.
 */
import { gradeRange, type ProgressionLevel } from './curriculum';

export type CurriculumView = 'grouped' | 'yearly';

export const parseCurriculumView = (raw: unknown): CurriculumView => (raw === 'grouped' ? 'grouped' : 'yearly');

export type GroupPlan = {
  /** First, Second and Third Term. */
  terms: readonly [string, string, string];
  /** What each learner has finished by the end of the year. Sits inside sentences. */
  milestone: string;
};

export type GroupTrack = {
  name: string;
  stage: 'primary' | 'secondary';
  grades: readonly string[];
  plans: readonly GroupPlan[];
};

export const GROUP_TRACKS: readonly GroupTrack[] = [
  {
    name: 'Explorers',
    stage: 'primary',
    grades: ['Basic 1', 'Basic 2', 'Basic 3'],
    plans: [
      { terms: ['Moving characters in Scratch', 'Stories with sound and scenes', 'A first simple game'], milestone: 'an animated story they can explain' },
      { terms: ['Keeping score', 'Counting and maths games', 'Improving a friend’s game'], milestone: 'a maths game another child can play' },
      { terms: ['Drawing patterns with code', 'Quizzes with right and wrong answers', 'Teaching a computer to sort pictures'], milestone: 'a picture quiz they made themselves' },
    ],
  },
  {
    name: 'Creators',
    stage: 'primary',
    grades: ['Basic 4', 'Basic 5', 'Basic 6'],
    plans: [
      { terms: ['Games with levels and lives', 'Training a picture sorter', 'A game that uses the sorter'], milestone: 'a game that uses a model they trained' },
      { terms: ['Robot board on screen: lights and buttons', 'Robot board on screen: sensors', 'An invention for a school problem'], milestone: 'a working on-screen invention' },
      { terms: ['First typed code in Python', 'Python quizzes and calculators', 'Charts from class data'], milestone: 'a Python tool their class can use' },
    ],
  },
  {
    name: 'Coders',
    stage: 'secondary',
    grades: ['JSS 1', 'JSS 2', 'JSS 3'],
    plans: [
      { terms: ['Python basics', 'Python games and tools', 'Checking work with an AI helper'], milestone: 'a Python program that solves a real task' },
      { terms: ['Building a web page', 'Styling it for a phone', 'Buttons and forms that respond'], milestone: 'a website for the school or a local business' },
      { terms: ['Collecting and charting data', 'Training a simple AI model', 'An app that uses the model'], milestone: 'an app that uses a model they trained' },
    ],
  },
  {
    name: 'Makers',
    stage: 'secondary',
    grades: ['SS 1', 'SS 2', 'SS 3'],
    plans: [
      { terms: ['Designing an app people can use', 'Building the pages', 'Saving information safely'], milestone: 'a web app that keeps records' },
      { terms: ['Using AI services in an app', 'Automating a boring task', 'Testing with real users'], milestone: 'an AI tool other people have tried' },
      { terms: ['Choosing a problem to solve', 'Building and improving the product', 'Presenting the portfolio'], milestone: 'a finished product and a portfolio' },
    ],
  },
];

export type QuotedGroup = GroupTrack & { label: string };

/**
 * The groups a quote covers, trimmed to the years it sells.
 *
 * An offer that stops at SS 2 has a two-year group at the top, with two plans.
 * With no published curriculum to read the years from, every year is covered.
 */
export function groupsForLevels(levels: readonly Pick<ProgressionLevel, 'grade'>[]): QuotedGroup[] {
  const sold = new Set(levels.map((l) => l.grade));
  return GROUP_TRACKS.flatMap((g) => {
    const grades = sold.size ? g.grades.filter((x) => sold.has(x)) : [...g.grades];
    if (!grades.length) return [];
    return [{ ...g, grades, plans: g.plans.slice(0, grades.length), label: gradeRange(grades.map((grade) => ({ grade }) as ProgressionLevel)) }];
  });
}

export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** How the groups fit into one visit. */
export const VISIT_DAY =
  'We visit once a week and teach the groups one after another, one hour each. A group of more than 35 learners is split in two.';

/**
 * One hour, minute by minute, for three kinds of learner at once.
 *
 * Owners ask what happens to a slow learner when there is only an hour. The
 * answer has to be something a facilitator does at a set time, not a promise.
 */
export const LESSON_HOUR: ReadonlyArray<{ time: string; everyone: string; slower: string; faster: string }> = [
  { time: '0–10 min', everyone: 'Look back at last week’s work', slower: 'Finishes last week’s task', faster: 'Helps a partner fix a mistake' },
  { time: '10–20 min', everyone: 'Watch one new step', slower: 'Sees the step a second time', faster: 'Starts straight away' },
  { time: '20–50 min', everyone: 'Make it, in pairs', slower: 'Gets a half-built file, and the facilitator sits with them first', faster: 'Takes the harder task' },
  { time: '50–60 min', everyone: 'Show the work', slower: 'Is noted for help next week if not finished', faster: 'Explains how it was made' },
];

/** What happens when an hour was not enough, in the order it happens. */
export const SLOW_LEARNER_STEPS: ReadonlyArray<{ title: string; body: string }> = [
  { title: 'One lesson behind', body: 'The next lesson starts with their unfinished task.' },
  { title: 'Two lessons behind', body: 'Your school gets a WhatsApp message with practice for home. It needs no computer.' },
  { title: 'Online catch-up, if you ask', body: 'We agree a time. The learner needs a phone or computer, and internet.' },
  { title: 'Still behind at the end', body: 'They finish a smaller version of the project, and get help first in the new term.' },
];

/** How a learner climbs without skipping a step. */
export const BUILD_UP_STEPS: ReadonlyArray<{ title: string; body: string }> = [
  { title: 'Start check', body: 'In the first lesson each learner makes one small thing. It shows where to begin.' },
  { title: 'Level 1, then Level 2', body: 'Level 1 reads it, finds it, then fills a gap with help. Level 2 makes it alone. Writing starts in Basic 2.' },
  { title: 'A new plan each year', body: 'Nobody repeats a topic. A learner who joins later is first taught the basics they missed.' },
  { title: 'Move up with proof', body: 'The project and term reports go with the learner into the next group.' },
];

/**
 * What a school can hold us to each term.
 *
 * Every figure comes from records the facilitators already keep: the register
 * and the published results. The targets sit close to what learners have really
 * reached (in December 2026, 92% of results were 50 or above, 83% in practical
 * work), so they are hard enough to mean something and not a wish.
 */
export const TERM_TARGETS: ReadonlyArray<{ check: string; target: string; missed: string }> = [
  { check: 'Attendance', target: 'Each learner is in at least 8 of every 10 lessons', missed: 'You get the names, so the school can speak to the parents' },
  { check: 'Practical work', target: '8 in 10 learners score 50 or more', missed: 'We slow down and teach the weak step again' },
  { check: 'Term result', target: '9 in 10 learners score 50 or more', missed: 'We agree a help plan for each learner below 50' },
];
