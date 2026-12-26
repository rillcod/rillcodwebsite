/**
 * What a team writes on its own page for each step. The questions are a real job for a real person:
 * the answers to one step are what the next step is built from, and what the teacher checks.
 */
import { readProgress, TEAM_KINDS, type TeamKind, type TeamProgress } from './teams';

/** `by` is the role that leads this question, so everyone has something to do. */
export type Ask = { key: string; by: string; ask: string; hint: string; pick?: string[]; number?: true };

const PEOPLE = ['A shop or market stall', 'A food seller', 'A tailor or hair salon', 'A farmer', 'Our school office', 'A church or mosque', 'A family at home'];
export const TEAM_WORK: Record<TeamKind, Record<string, Ask[]>> = {
  project: {
    idea: [
      { key: 'who', by: 'Leader', ask: 'Who are we helping?', hint: 'A real person or place near us', pick: PEOPLE },
      { key: 'said', by: 'Speaker', ask: 'Ask them what wastes their time or money. What did they say?', hint: 'Customers keep asking the price of everything. Go with your teacher or a parent.' },
      { key: 'does', by: 'Designer', ask: 'What will our project do for them?', hint: 'Show each price and add up what a customer buys' },
    ],
    plan: [
      { key: 'see', by: 'Designer', ask: 'What will they see first?', hint: 'The shop name and a list of ten things' },
      { key: 'facts', by: 'Speaker', ask: 'Which real names, prices or times will we use?', hint: 'Garri ₦1,200, beans ₦1,800, rice ₦2,000' },
      { key: 'parts', by: 'Leader', ask: 'Who makes which part?', hint: 'Ada: the list. Musa: the total. Efe: the colours.' },
    ],
    first: [
      { key: 'works', by: 'Builder', ask: 'What works now?', hint: 'You can choose three things and see the right total' },
      { key: 'proof', by: 'Tester', ask: 'Try it with real numbers. What did you put in and what came out?', hint: 'Two garri and one rice gave ₦4,400. Correct.' },
      { key: 'stuck', by: 'Leader', ask: 'What is still not working?', hint: 'It does not start again for the next customer' },
    ],
    test: [
      { key: 'tester', by: 'Leader', ask: 'Which team tested it?', hint: 'Team Eagles' },
      { key: 'saw', by: 'Tester', ask: 'Where did they get stuck?', hint: 'They did not know where to press' },
      { key: 'fixes', by: 'Builder', ask: 'What will we fix, biggest first?', hint: '1. Make the button bigger. 2. Clear the total.' },
    ],
    fix: [
      { key: 'changed', by: 'Builder', ask: 'What did we change?', hint: 'The button is bigger and says Add' },
      { key: 'again', by: 'Tester', ask: 'Someone tried it again. What happened this time?', hint: 'They found the total without help' },
      { key: 'ours', by: 'Designer', ask: 'What did we add to make it ours?', hint: 'A greeting with the name of the shop' },
    ],
    show: [
      { key: 'tried', by: 'Tester', ask: 'How many people used it?', hint: '12', number: true },
      { key: 'said', by: 'Speaker', ask: 'What did the person we helped say?', hint: 'I can use this on Saturday when the shop is full' },
      { key: 'next', by: 'Leader', ask: 'What would we build next?', hint: 'A list of who has not paid' },
    ],
  },
  film: {
    story: [
      { key: 'who', by: 'Writer', ask: 'Who is it about, and where?', hint: 'Tobi, 13, in a busy street in Benin City' },
      { key: 'trouble', by: 'Director', ask: 'What goes wrong?', hint: 'He finds a phone and his friend tells him to keep it' },
      { key: 'end', by: 'Voice', ask: 'How does it end, and what should people remember?', hint: 'He gives it back and gets something better: trust' },
    ],
    script: [
      { key: 'first', by: 'Writer', ask: 'What is the first line people hear?', hint: 'Tobi! Whose phone is that?' },
      { key: 'parts', by: 'Director', ask: 'Who wrote which part?', hint: 'Ada: the start. Musa: the trouble. Efe: the ending.' },
      { key: 'minutes', by: 'Voice', ask: 'Read it aloud with a timer. How many minutes?', hint: '5', number: true },
    ],
    scenes: [
      { key: 'look', by: 'Prompt maker', ask: 'Which words describe our main character every time?', hint: 'A 13-year-old Nigerian boy, blue school shirt, short hair, red bag' },
      { key: 'count', by: 'Director', ask: 'How many scenes did we draw?', hint: '12', number: true },
      { key: 'moves', by: 'Editor', ask: 'Which scenes must move?', hint: 'The chase, the phone ringing, the hug' },
    ],
    voices: [
      { key: 'cast', by: 'Voice', ask: 'Who is the voice of each character?', hint: 'Ada: the mother. Musa: Tobi.' },
      { key: 'wrong', by: 'Prompt maker', ask: 'What did AI get wrong in a picture, and which words fixed it?', hint: 'The shirt changed colour. We added “blue school shirt”.' },
      { key: 'left', by: 'Editor', ask: 'Which scenes still need a picture or a voice?', hint: 'Scenes 7 and 9' },
    ],
    clips: [
      { key: 'moments', by: 'Director', ask: 'Which moments did we make move?', hint: 'The chase, the phone ringing, the hug' },
      { key: 'prompt', by: 'Prompt maker', ask: 'Write the prompt that worked best.', hint: 'He runs past a yellow bus, the camera follows, evening light' },
      { key: 'wrong', by: 'Editor', ask: 'What looked wrong, and what did we do?', hint: 'His hand looked strange, so we made that clip again' },
    ],
    film: [
      { key: 'minutes', by: 'Editor', ask: 'How many minutes is the film?', hint: '5', number: true },
      { key: 'saw', by: 'Voice', ask: 'Another team watched it. What did they not hear or understand?', hint: 'The music was louder than the mother' },
      { key: 'changed', by: 'Director', ask: 'What three things did we fix?', hint: 'Lower music, shorter start, bigger words' },
    ],
    built: [
      { key: 'hard', by: 'Director', ask: 'What was the hardest part?', hint: 'Keeping Tobi the same in every scene' },
      { key: 'human', by: 'Writer', ask: 'What did we do that AI could not?', hint: 'We chose the story and acted the voices' },
      { key: 'parts', by: 'Editor', ask: 'What does each person show?', hint: 'Ada: the drawings. Musa: the recording.' },
    ],
    website: [
      { key: 'title', by: 'Writer', ask: 'What is the title, and the one line under it?', hint: 'The Phone. What would you do if nobody saw you?' },
      { key: 'parts', by: 'Editor', ask: 'What is on the page?', hint: 'The film, our names, how we built it' },
      { key: 'phone', by: 'Prompt maker', ask: 'Open it on a phone. What did we have to fix?', hint: 'The picture was too wide' },
    ],
    advert: [
      { key: 'one', by: 'Writer', ask: 'What is the first line of advert one?', hint: 'He found ₦200,000 on the road.' },
      { key: 'two', by: 'Voice', ask: 'What is the first line of advert two?', hint: 'What would you do if nobody saw you?' },
      { key: 'votes', by: 'Editor', ask: 'Ask ten people. How many chose each one, and why?', hint: 'One: 3. Two: 7. They wanted to answer the question.' },
    ],
    show: [
      { key: 'tried', by: 'Editor', ask: 'How many people watched it?', hint: '40', number: true },
      { key: 'said', by: 'Voice', ask: 'What did somebody say after watching?', hint: 'I will show this to my brother' },
      { key: 'next', by: 'Director', ask: 'What would we do better next time?', hint: 'Record the voices before the pictures' },
    ],
  },
};

const MOST = 280;
export const tidyAnswer = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MOST) : '');
/** The page opens without a password, so nobody's number or address may be written on it. */
export const isPrivate = (value: string): boolean => /\S+@\S+\.\S+/.test(value) || /(?:\+?234|0)[789][\s-]?\d(?:[\s-]?\d){8}/.test(value);

const asksOf = ({ kind }: TeamProgress, step: string | undefined): Ask[] => (step && Object.hasOwn(TEAM_WORK[kind], step) ? TEAM_WORK[kind][step] : []);
export const currentStep = ({ kind, done }: TeamProgress): string | undefined => TEAM_KINDS[kind].steps.find(([key]) => !done.includes(key))?.[0];
/** The questions of a step with what the team has written so far. */
export const answersFor = (progress: TeamProgress, step = currentStep(progress)) => asksOf(progress, step).map((ask) => ({ ...ask, answer: progress.work?.[step!]?.[ask.key] ?? '' }));
/** Every question of the step they are on has an answer, so the teacher can look. */
export function isReady(progress: TeamProgress): boolean {
  const asks = answersFor(progress);
  return asks.length > 0 && asks.every((item) => item.answer);
}
export const hasBegun = (value: unknown): boolean => { const progress = readProgress(value); return progress.done.length > 0 || Object.keys(progress.work ?? {}).length > 0; };

/** Earlier answers that the step they are on is built from. */
const NEEDS: Record<TeamKind, Record<string, string[]>> = {
  project: { plan: ['idea'], first: ['idea.does', 'plan'], test: ['idea.who', 'idea.does'], fix: ['test.saw', 'test.fixes'], show: ['idea', 'fix.changed'] },
  film: { script: ['story'], scenes: ['story', 'script.first'], voices: ['scenes.look', 'scenes.count'], clips: ['scenes.look', 'scenes.moves'], film: ['voices.left', 'clips.moments'], built: ['voices.wrong', 'clips.wrong'], website: ['story'], advert: ['story.trouble', 'website.title'], show: ['story', 'advert.votes'] },
};
export function carriedWork(progress: TeamProgress): Array<{ ask: string; answer: string }> {
  const step = currentStep(progress);
  // At the end they get the whole story of their work, which is what they stand up and say.
  const wanted = step ? NEEDS[progress.kind][step] ?? [] : TEAM_KINDS[progress.kind].steps.map(([key]) => key);
  return wanted.flatMap((item) => {
    const [from, key] = item.split('.');
    return answersFor(progress, from).filter((one) => one.answer && (!key || one.key === key)).map(({ ask, answer }) => ({ ask, answer }));
  });
}

/** Puts what one phone wrote into the step. Only the questions it sends change, so two phones can work together. */
export function withAnswers(progress: TeamProgress, step: string, answers: unknown): { progress?: TeamProgress; problem?: string } {
  if (step !== currentStep(progress)) return { problem: 'Your teacher has marked this step as finished. Open the page again to see the next one.' };
  const given = answers && typeof answers === 'object' ? (answers as Record<string, unknown>) : {};
  const now = { ...progress.work?.[step] };
  for (const ask of asksOf(progress, step)) {
    if (!Object.hasOwn(given, ask.key)) continue;
    const answer = tidyAnswer(given[ask.key]);
    if (isPrivate(answer)) return { problem: 'Please leave out phone numbers and email addresses.' };
    if (ask.number && answer && !/^\d{1,5}$/.test(answer)) return { problem: `“${ask.ask}” needs a number.` };
    if (answer) now[ask.key] = answer; else delete now[ask.key];
  }
  return { progress: { ...progress, work: { ...progress.work, [step]: now } } };
}
