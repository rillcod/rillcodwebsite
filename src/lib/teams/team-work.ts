/**
 * What a team writes on its own page for each step. The questions are a real job for a real person:
 * the answers to one step are what the next step is built from, and what the teacher checks.
 */
import { readProgress, TEAM_KINDS, type TeamKind, type TeamProgress } from './teams';

/** `by` is the role that leads this question, so everyone has something to do. `think` is a clue that asks, `hint` is an example. */
export type Ask = { key: string; by: string; ask: string; think: string; hint: string; pick?: string[]; number?: true };

const PEOPLE = ['A shop or market stall', 'A food seller', 'A tailor or hair salon', 'A farmer', 'Our school office', 'A church or mosque', 'A family at home'];
export const TEAM_WORK: Record<TeamKind, Record<string, Ask[]>> = {
  project: {
    idea: [
      { key: 'who', by: 'Leader', ask: 'Who are we helping?', think: 'Who do you pass every day that works hard for their money?', hint: 'A real person or place near us', pick: PEOPLE },
      { key: 'said', by: 'Speaker', ask: 'Ask them what wastes their time or money. What did they say?', think: 'What do they do again and again, or keep forgetting?', hint: 'Customers keep asking the price of everything. Go with your teacher or a parent.' },
      { key: 'does', by: 'Designer', ask: 'What will our project do for them?', think: 'Which one of those troubles could a small tool take away?', hint: 'Show each price and add up what a customer buys' },
    ],
    plan: [
      { key: 'see', by: 'Designer', ask: 'What will they see first?', think: 'When they open it, what do they need most?', hint: 'The shop name and a list of ten things' },
      { key: 'facts', by: 'Speaker', ask: 'Which real names, prices or times will we use?', think: 'What did they tell you that is true and can be checked?', hint: 'Garri ₦1,200, beans ₦1,800, rice ₦2,000' },
      { key: 'parts', by: 'Leader', ask: 'Who makes which part?', think: 'What is each person good at, and what do they want to learn?', hint: 'Ada: the list. Musa: the total. Efe: the colours.' },
    ],
    first: [
      { key: 'works', by: 'Builder', ask: 'What works now?', think: 'What can someone do with it today that they could not do yesterday?', hint: 'You can choose three things and see the right total' },
      { key: 'proof', by: 'Tester', ask: 'Try it with real numbers. What did you put in and what came out?', think: 'What answer did you expect before you pressed the button?', hint: 'Two garri and one rice gave ₦4,400. Correct.' },
      { key: 'stuck', by: 'Leader', ask: 'What is still not working?', think: 'Which part did you leave for later, and why?', hint: 'It does not start again for the next customer' },
    ],
    test: [
      { key: 'tester', by: 'Leader', ask: 'Which team tested it?', think: 'Who has never seen your project before?', hint: 'Team Eagles' },
      { key: 'saw', by: 'Tester', ask: 'Where did they get stuck?', think: 'Where did they stop, frown or ask you something?', hint: 'They did not know where to press' },
      { key: 'fixes', by: 'Builder', ask: 'What will we fix, biggest first?', think: 'Which problem would stop someone from using it at all?', hint: '1. Make the button bigger. 2. Clear the total.' },
    ],
    fix: [
      { key: 'changed', by: 'Builder', ask: 'What did we change?', think: 'What does it look like now, and how was it before?', hint: 'The button is bigger and says Add' },
      { key: 'again', by: 'Tester', ask: 'Someone tried it again. What happened this time?', think: 'Did they do it alone this time? How do you know?', hint: 'They found the total without help' },
      { key: 'ours', by: 'Designer', ask: 'What did we add to make it ours?', think: 'What would nobody else have thought of?', hint: 'A greeting with the name of the shop' },
    ],
    show: [
      { key: 'tried', by: 'Tester', ask: 'How many people used it?', think: 'Count only the people who touched it themselves.', hint: '12', number: true },
      { key: 'said', by: 'Speaker', ask: 'What did the person we helped say?', think: 'What were their exact words?', hint: 'I can use this on Saturday when the shop is full' },
      { key: 'next', by: 'Leader', ask: 'What would we build next?', think: 'What did people ask for that it cannot do yet?', hint: 'A list of who has not paid' },
    ],
  },
  film: {
    story: [
      { key: 'who', by: 'Writer', ask: 'Who is it about, and where?', think: 'Who would people your age care about?', hint: 'Tobi, 13, in a busy street in Benin City' },
      { key: 'trouble', by: 'Director', ask: 'What goes wrong?', think: 'What choice is hard for them, with a good side and a bad side?', hint: 'He finds a phone and his friend tells him to keep it' },
      { key: 'end', by: 'Voice', ask: 'How does it end, and what should people remember?', think: 'What is different about them at the end?', hint: 'He gives it back and gets something better: trust' },
    ],
    script: [
      { key: 'first', by: 'Writer', ask: 'What is the first line people hear?', think: 'What would make someone stop walking and listen?', hint: 'Tobi! Whose phone is that?' },
      { key: 'parts', by: 'Director', ask: 'Who wrote which part?', think: 'Which part does each person understand best?', hint: 'Ada: the start. Musa: the trouble. Efe: the ending.' },
      { key: 'minutes', by: 'Voice', ask: 'Read it aloud with a timer. How many minutes?', think: 'Did you read it slowly, the way people really talk?', hint: '5', number: true },
    ],
    scenes: [
      { key: 'look', by: 'Prompt maker', ask: 'Which words describe our main character every time?', think: 'If someone met them in a crowd, how would they know them?', hint: 'A 13-year-old Nigerian boy, blue school shirt, short hair, red bag' },
      { key: 'count', by: 'Director', ask: 'How many scenes did we draw?', think: 'Count the boxes on your paper.', hint: '12', number: true },
      { key: 'moves', by: 'Editor', ask: 'Which scenes must move?', think: 'In which moment does something change or happen fast?', hint: 'The chase, the phone ringing, the hug' },
    ],
    voices: [
      { key: 'cast', by: 'Voice', ask: 'Who is the voice of each character?', think: 'Whose voice sounds most like that person?', hint: 'Ada: the mother. Musa: Tobi.' },
      { key: 'wrong', by: 'Prompt maker', ask: 'What did AI get wrong in a picture, and which words fixed it?', think: 'Put your picture next to your drawing. What is different?', hint: 'The shirt changed colour. We added “blue school shirt”.' },
      { key: 'left', by: 'Editor', ask: 'Which scenes still need a picture or a voice?', think: 'Play it from the start. Where is there a gap?', hint: 'Scenes 7 and 9' },
    ],
    clips: [
      { key: 'moments', by: 'Director', ask: 'Which moments did we make move?', think: 'Where would a still picture feel boring?', hint: 'The chase, the phone ringing, the hug' },
      { key: 'prompt', by: 'Prompt maker', ask: 'Write the prompt that worked best.', think: 'Which words changed the picture the most?', hint: 'He runs past a yellow bus, the camera follows, evening light' },
      { key: 'wrong', by: 'Editor', ask: 'What looked wrong, and what did we do?', think: 'Look at hands, faces and clothes. What moved in a strange way?', hint: 'His hand looked strange, so we made that clip again' },
    ],
    film: [
      { key: 'minutes', by: 'Editor', ask: 'How many minutes is the film?', think: 'Look at the time at the end of the film.', hint: '5', number: true },
      { key: 'saw', by: 'Voice', ask: 'Another team watched it. What did they not hear or understand?', think: 'Where did they look away or ask “what did he say?”', hint: 'The music was louder than the mother' },
      { key: 'changed', by: 'Director', ask: 'What three things did we fix?', think: 'What did you do about each thing they told you?', hint: 'Lower music, shorter start, bigger words' },
    ],
    built: [
      { key: 'hard', by: 'Director', ask: 'What was the hardest part?', think: 'When did you almost give up?', hint: 'Keeping Tobi the same in every scene' },
      { key: 'human', by: 'Writer', ask: 'What did we do that AI could not?', think: 'Which choices came from your own heads?', hint: 'We chose the story and acted the voices' },
      { key: 'parts', by: 'Editor', ask: 'What does each person show?', think: 'What did each person do that you can show?', hint: 'Ada: the drawings. Musa: the recording.' },
    ],
    website: [
      { key: 'title', by: 'Writer', ask: 'What is the title, and the one line under it?', think: 'What would make a stranger press play?', hint: 'The Phone. What would you do if nobody saw you?' },
      { key: 'parts', by: 'Editor', ask: 'What is on the page?', think: 'What does a visitor want to see first, second and third?', hint: 'The film, our names, how we built it' },
      { key: 'phone', by: 'Prompt maker', ask: 'Open it on a phone. What did we have to fix?', think: 'Hold the phone upright. What is cut off or too small?', hint: 'The picture was too wide' },
    ],
    advert: [
      { key: 'one', by: 'Writer', ask: 'What is the first line of advert one?', think: 'Which moment would make someone ask “what happens next?”', hint: 'He found ₦200,000 on the road.' },
      { key: 'two', by: 'Voice', ask: 'What is the first line of advert two?', think: 'How can this one feel different from the first?', hint: 'What would you do if nobody saw you?' },
      { key: 'votes', by: 'Editor', ask: 'Ask ten people. How many chose each one, and why?', think: 'What reason did most of them give?', hint: 'One: 3. Two: 7. They wanted to answer the question.' },
    ],
    show: [
      { key: 'tried', by: 'Editor', ask: 'How many people watched it?', think: 'Count the people who stayed until the end.', hint: '40', number: true },
      { key: 'said', by: 'Voice', ask: 'What did somebody say after watching?', think: 'What were their exact words?', hint: 'I will show this to my brother' },
      { key: 'next', by: 'Director', ask: 'What would we do better next time?', think: 'What took the longest, and how could it be easier?', hint: 'Record the voices before the pictures' },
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
/** Remembers that they asked for help with this question, so the teacher sees where they had to think hard. */
export function withHelp(progress: TeamProgress, step: string, key: string): TeamProgress {
  const mark = `${step}.${key}`;
  return step !== currentStep(progress) || progress.helped?.includes(mark) ? progress : { ...progress, helped: [...(progress.helped ?? []), mark] };
}
/** The questions of the step they are on where they asked for help. */
export const helpedWith = (progress: TeamProgress): string[] => answersFor(progress).filter((item) => progress.helped?.includes(`${currentStep(progress)}.${item.key}`)).map((item) => item.ask);
/** Every question of the step they are on has an answer, so the teacher can look. */
export function isReady(progress: TeamProgress): boolean {
  const asks = answersFor(progress);
  return asks.length > 0 && asks.every((item) => item.answer);
}
export const hasBegun = (value: unknown): boolean => { const progress = readProgress(value); return progress.done.length > 0 || Object.keys(progress.board?.ideas ?? {}).length > 0 || Object.keys(progress.work ?? {}).length > 0; };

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
