/**
 * Why a lesson matters and what it gives the term project. The learner reads it at the top of the
 * page, and the teacher says it at the start of the lesson.
 */
import type { Idea } from '@/lib/practice/code-questions';

export type Purpose = { why: string; use: string };
export const PURPOSE: Partial<Record<Idea, Purpose>> = {
  python: { why: 'Every app must remember things, such as your name.', use: 'keep the names and words it needs' },
  operators: { why: 'Shops, banks and games do this all day.', use: 'work out a price, a total or a score' },
  io: { why: 'People like things that speak to them by name.', use: 'ask the person what they want' },
  choose: { why: 'This is how a phone decides if your password is right.', use: 'give a different answer to each person' },
  loops: { why: 'Computers do the boring part, so you do not have to.', use: 'repeat turns, rounds or lines without extra code' },
  functions: { why: 'Big programs are small jobs with good names.', use: 'give each teammate one job to write' },
  lists: { why: 'Your contacts and your songs are lists.', use: 'keep many names, items or scores together' },
  dictionary: { why: 'This is how a phone finds a number from a name.', use: 'find a price, a mark or a number fast' },
  files: { why: 'Without a file, everything is lost when the program closes.', use: 'remember scores or records until next time' },
  errors: { why: 'Real people type the wrong thing. Good programs stay calm.', use: 'keep working when a visitor types something odd' },
  objects: { why: 'Games use this for every player, car and enemy.', use: 'make many players or items from one plan' },
  modules: { why: 'You do not have to build every tool yourself.', use: 'add chance, dates or maths in one line' },
  web: { why: 'Every website you visit is made this way.', use: 'show people what the project is' },
  page: { why: 'People stay on a page that is easy to read.', use: 'make it look like one team made it' },
  app: { why: 'This is how a page stops being a poster and starts to help.', use: 'answer the visitor who taps a button' },
  block: { why: 'Every game and cartoon starts with small steps like these.', use: 'bring the first character to life' },
  talk: { why: 'A story is better when it answers you.', use: 'talk with the player' },
  direction: { why: 'Games and maps both need to know the exact place.', use: 'send each character to the right place' },
  move: { why: 'Games and maps both need to know the exact place.', use: 'send each character to the right place' },
  count: { why: 'Three blocks can do the work of eight.', use: 'make a dance, a walk or a pattern' },
  repeat: { why: 'Three blocks can do the work of eight.', use: 'make a dance, a walk or a pattern' },
  event: { why: 'A game is only a game when you are in control.', use: 'let the player control it' },
  score: { why: 'Without a score, nobody knows who is winning.', use: 'count points or lives' },
  ownBlock: { why: 'Make it once, then use it again and again.', use: 'give a character its own special move' },
  lights: { why: 'Traffic lights and shop signs work like this.', use: 'show people what is happening' },
  chart: { why: 'A picture of numbers is quicker to understand than the numbers.', use: 'prove what people really want' },
  sorter: { why: 'Phones learn to know your face from examples like these.', use: 'teach it to tell things apart' },
  model: { why: 'AI is only as good as the examples it learns from.', use: 'teach it to tell things apart' },
  design: { why: 'People decide in seconds if they will read it.', use: 'invite people to the show' },
  prompt: { why: 'A clear question gets a useful answer.', use: 'get help from AI and still check it' },
  picture: { why: 'The picture in your head must reach other people.', use: 'make pictures that match each other' },
  video: { why: 'A plan on paper saves many hours and many clips.', use: 'know every scene before you make it' },
  story: { why: 'Nobody shares a film with a weak story.', use: 'give people a reason to keep watching' },
  script: { why: 'The voices and pictures all follow the words.', use: 'give everyone the same words to work from' },
  voice: { why: 'People forgive a simple picture, but not bad sound.', use: 'make the characters feel alive' },
  edit: { why: 'Films are made better by what we take out.', use: 'turn our pieces into one film' },
  advert: { why: 'A good film needs people to know about it.', use: 'bring people to watch it' },
  judge: { why: 'You learn to make good work by looking carefully.', use: 'fix the weak parts before the show' },
};
