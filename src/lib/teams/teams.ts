/**
 * Teams for a class: who is together, whose turn it is to do what, and how far they have come.
 *
 * Nothing here needs a learner to sign in. The team does each step on its own page, opened from a
 * link, and the teacher looks at the work and ticks the step.
 */
import { courseFamily } from '@/lib/practice/code-questions';
import { readBoard, readReport, type Board, type TeamReport } from './board';

export type TeamKind = 'film' | 'project';
/** `leader` is the learner who chose the team, when leaders chose. */
/** `work` is what the team wrote on its page, by step and question. `auto` are the finished steps the system checked by itself. `helped` are the questions, as step.key, where they asked for help. `autoDay` is the last day the system opened a step. */
export type TeamProgress = { kind: TeamKind; done: string[]; auto?: string[]; autoDay?: string; helped?: string[]; leader?: string; work?: Record<string, Record<string, string>>; /** The ideas they shared for each step. */ board?: Board; /** The last thing they told their teacher. */ report?: TeamReport };
export type Teammate = { id: string; full_name: string; grade: string | null };

/** For someone doing it for the first time: what to open, what to do, and how to know it is finished. */
export type StepGuide = { use: string; how: string[]; ready: string; open?: string };
const PLAYGROUND = '/dashboard/playground';

export const TEAM_KINDS: Record<TeamKind, { label: string; roles: string[]; steps: Array<[string, string, StepGuide]> }> = {
  film: {
    label: 'A film',
    roles: ['Director', 'Writer', 'Prompt maker', 'Voice', 'Editor'],
    steps: [
      ['story', 'Choose the story', { use: 'Paper and pen', how: ['Each person tells one idea in a minute', 'Vote for the one everyone wants to see', 'Write who, where, the problem and the ending'], ready: 'Anyone in the team can tell the story in one minute.' }],
      ['script', 'Write the script', { use: 'Paper or a phone note', how: ['Share the film: each person owns one part', 'Write who speaks, what they say and what we see', 'Read it aloud and time it'], ready: 'The whole script takes about five minutes to read.' }],
      ['scenes', 'Draw the scenes', { use: 'Paper and pencil', how: ['Draw one small box for each scene', 'Choose how each character always looks', 'Mark the scenes that must move'], ready: 'Someone who has not read the script can follow the drawings.' }],
      ['voices', 'Pictures and voices', { use: 'The class AI picture tool and a phone recorder', how: ['Make one picture for each scene with your teacher', 'Use the same character words every time', 'Record each line in a quiet place'], ready: 'Every scene has a picture and a clear voice.' }],
      ['clips', 'Make the AI clips', { use: 'The class AI video tool, with your teacher', how: ['Pick your 8 to 10 biggest moments', 'Write each prompt on paper first', 'Save the good ones with the scene number'], ready: 'Your chosen moments move, and the character looks the same.' }],
      ['film', 'Finish the film', { use: 'The class video editor', how: ['Put everything in order', 'Add music, then turn it down under the voices', 'Watch it with another team and fix three things'], ready: 'It plays from start to end and every word is clear.' }],
      ['built', 'Show how we built it', { use: 'Your real class photos and videos, and the editor', how: ['Show the start, the hard part and the finish', 'Say what AI got wrong and how you fixed it', 'Show faces only if parents agreed'], ready: 'It is under a minute and everyone had a part.' }],
      ['website', 'Build the website', { use: 'Rillcod Playground', open: PLAYGROUND, how: ['Choose Web page, then the idea “Our Film Website”', 'Change the words and add your pictures', 'Save it and ask your teacher to put it online'], ready: 'It opens on a phone and the film plays.' }],
      ['advert', 'Make the adverts', { use: 'Paper, then the class video editor', how: ['Write two first lines that make people stop', 'Make a short advert from each one', 'Show both to people and count who wants to watch'], ready: 'You chose the better advert and can say why.' }],
      ['show', 'Show the film', { use: 'Your film, your website and your voice', how: ['Practise with a timer', 'Play the film, then show the website', 'Ask people to colour the stars on “Our project show” in your book'], ready: 'Everyone in the team answered a question about it.' }],
    ],
  },
  project: {
    label: 'A project',
    roles: ['Leader', 'Builder', 'Designer', 'Tester', 'Speaker'],
    steps: [
      ['idea', 'Choose the idea', { use: 'Paper and pen', how: ['Name a small problem at home or school', 'Each person gives one idea to solve it', 'Choose one you can finish this term'], ready: 'You can say who it helps in one sentence.' }],
      ['plan', 'Plan it on paper', { use: 'Your activity book', how: ['Draw what people will see', 'List the parts to build', 'Give each part to someone'], ready: 'Every person knows their part.' }],
      ['first', 'Make the first version', { use: 'The tool you use in class', open: PLAYGROUND, how: ['Build only the most important part. In the Playground, “Build with AI” can help you start', 'Run it often', 'Save it with your team name'], ready: 'The main part works, even if it is plain.' }],
      ['test', 'Let another team test it', { use: 'Your project and your activity book', how: ['Give it to them and stay quiet', 'Write where they got stuck', 'Ask what they would change first'], ready: 'You have three things to fix.' }],
      ['fix', 'Fix and improve it', { use: 'The tool you use in class', open: PLAYGROUND, how: ['Fix the biggest problem first', 'Test it again after each change', 'Add one thing that makes it yours'], ready: 'The other team can use it without help.' }],
      ['show', 'Show and explain it', { use: 'Your project and your voice', how: ['Say who it helps, then let people use it', 'Ask them to colour the stars on “Our project show” in your book', 'Each person explains one part'], ready: 'Anyone in the team can answer a question about it.' }],
    ],
  },
};
const NAMES = ['Lions', 'Eagles', 'Rockets', 'Stars', 'Panthers', 'Falcons', 'Comets', 'Tigers', 'Dolphins', 'Cheetahs', 'Lightning', 'Diamonds', 'Hawks', 'Pioneers', 'Trailblazers', 'Champions', 'Explorers', 'Inventors', 'Dreamers', 'Builders'];

export function readProgress(value: unknown): TeamProgress {
  const raw = (value ?? {}) as Partial<TeamProgress>;
  const kind: TeamKind = raw.kind === 'film' ? 'film' : 'project';
  const known = TEAM_KINDS[kind].steps.map(([key]) => key);
  const work = Object.fromEntries(known.flatMap((key) => {
    const said = Object.entries(raw.work?.[key] ?? {}).filter((entry) => typeof entry[1] === 'string' && entry[1]);
    return said.length ? [[key, Object.fromEntries(said)]] : [];
  }));
  const done = known.filter((key) => Array.isArray(raw.done) && raw.done.includes(key));
  const auto = done.filter((key) => Array.isArray(raw.auto) && raw.auto.includes(key));
  const helped = Array.isArray(raw.helped) ? raw.helped.filter((mark) => typeof mark === 'string' && known.includes(mark.split('.')[0])) : [];
  const board = readBoard(raw.board, known);
  const report = readReport(raw.report, known);
  return { kind, done, ...(board ? { board } : {}), ...(report ? { report } : {}), ...(typeof raw.autoDay === 'string' ? { autoDay: raw.autoDay } : {}), ...(helped.length ? { helped } : {}), ...(auto.length ? { auto } : {}), ...(typeof raw.leader === 'string' ? { leader: raw.leader } : {}), ...(Object.keys(work).length ? { work } : {}) };
}
const following = ({ kind, done }: TeamProgress) => TEAM_KINDS[kind].steps.find(([key]) => !done.includes(key));
export const nextStep = (progress: TeamProgress): string | null => following(progress)?.[1] ?? null;
export const nextGuide = (progress: TeamProgress): StepGuide | null => following(progress)?.[2] ?? null;

export type TeamStep = { key: string; label: string; ready: string };
export const teamKindFor = (course: string): TeamKind => (courseFamily(course) === 'media' ? 'film' : 'project');
/** Words in a topic that say this lesson is where the step is done. Other steps are spread evenly. */
const TOPIC_FOR: Record<string, RegExp> = {
  story: /\b(story|choosing)\b/i, script: /\b(script|writing)\b/i, scenes: /storyboard|\bscenes?\b/i, voices: /\bvoices?\b/i,
  clips: /\bclips?\b/i, film: /\bedit(ing)?\b/i, built: /how we built/i, website: /\bwebsites?\b/i, advert: /\b(adverts?|trailer)\b/i,
};

/**
 * The team project follows the scheme of work: for each week, the steps that go with it.
 * The scheme, the register, the team page and the activity book all read this, so they always agree.
 */
export function stepsInWeeks(kind: TeamKind, weeks: ReadonlyArray<{ topic: string; kind: string; carried?: boolean }>): TeamStep[][] {
  const placed: TeamStep[][] = weeks.map(() => []);
  const taught = weeks.flatMap((week, i) => (!week.carried && (week.kind === 'lesson' || week.kind === 'project' || (week.kind === 'exam' && /\bproject\b/i.test(week.topic))) ? [i] : []));
  if (!taught.length) return placed;
  const { steps } = TEAM_KINDS[kind];
  let from = 0;
  steps.forEach(([key, label, guide], i) => {
    const even = Math.ceil(((i + 1) * taught.length) / steps.length) - 1;
    const match = taught.map((_, at) => at).filter((at) => at >= from && Math.abs(at - even) <= 2 && TOPIC_FOR[key]?.test(weeks[taught[at]].topic))
      .sort((a, b) => Math.abs(a - even) - Math.abs(b - even))[0];
    from = Math.max(from, match ?? even);
    placed[taught[from]].push({ key, label, ready: guide.ready });
  });
  return placed;
}

/** What the teams do in one week, in a few words. Empty when no step goes with it. */
export const teamWorkIn = (course: string, weeks: Parameters<typeof stepsInWeeks>[1], week: { topic: string } | undefined): string =>
  (week ? stepsInWeeks(teamKindFor(course), weeks)[weeks.findIndex((item) => item === week)] ?? [] : []).map((step) => step.label).join(', ');

/** The same words always give the same number, and a small change gives a very different one. */
function order(words: string): number {
  let hash = 2166136261;
  for (let i = 0; i < words.length; i += 1) hash = Math.imul(hash ^ words.charCodeAt(i), 16777619);
  return (hash ^ (hash >>> 15)) >>> 0;
}
/** The oldest class first. An unknown grade goes last. */
function ageOf(grade: string | null): number {
  const found = (grade ?? '').toUpperCase().match(/(BASIC|PRIMARY|JSS|SSS?)\s*(\d+)/);
  return found ? Number(found[2]) + (found[1].startsWith('J') ? 6 : found[1].startsWith('S') ? 9 : 0) : 0;
}

/**
 * Puts learners into teams with older and younger ones spread evenly, so a mixed class helps itself.
 * Learners already in a team stay there: a new one joins the smallest team, and a new team starts
 * only when the others are full. `mix` is the term, so friends change from one term to the next.
 */
export function placeLearners(learners: readonly Teammate[], teams: ReadonlyArray<{ id: string; name: string; members: number }>, size: number, mix = '') {
  const full = Math.min(8, Math.max(2, Math.round(size) || 5));
  const seats = teams.map((team) => ({ id: team.id as string | null, name: team.name, had: team.members, add: [] as Teammate[] }));
  const room = seats.reduce((sum, seat) => sum + Math.max(0, full - seat.had), 0);
  const over = Math.max(0, learners.length - room);
  // One learner left over joins a team instead of working alone.
  const more = over === 0 || (over === 1 && seats.length) ? 0 : Math.ceil(over / full);
  for (const name of freshNames(more, teams.map((team) => team.name))) seats.push({ id: null, name, had: 0, add: [] });
  const oldestFirst = [...learners].sort((a, b) => ageOf(b.grade) - ageOf(a.grade) || order(mix + a.id) - order(mix + b.id) || a.id.localeCompare(b.id));
  for (const learner of oldestFirst) {
    const seat = seats.reduce((best, item) => (item.had + item.add.length < best.had + best.add.length ? item : best));
    seat.add.push(learner);
  }
  return seats.filter((seat) => seat.add.length > 0).map(({ id, name, add }) => ({ id, name, add }));
}

/** Everyone gets a turn at every role: the roles move on by one each week. A small team shares out the rest. */
export function rolesFor(kind: TeamKind, members: number, date: Date): string[] {
  const { roles } = TEAM_KINDS[kind];
  const week = Math.floor((date.getTime() / 86_400_000 + 3) / 7);
  const turn = (place: number) => roles[(place + week) % roles.length];
  return Array.from({ length: members }, (_, i) => (members >= roles.length ? turn(i)
    : roles.map((_, place) => place).filter((place) => place % members === i).map(turn).join(' and ')));
}
/** Someone who missed lessons is a helper until they are back, so no role is left waiting for them. */
export function teamRoles(kind: TeamKind, members: ReadonlyArray<{ away?: boolean }>, date: Date): string[] {
  const here = members.filter((one) => !one.away).length;
  const roles = rolesFor(kind, here || members.length, date);
  let at = 0;
  return members.map((one) => (one.away && here ? 'Helper' : roles[at++]));
}

/** How many people each leader chooses before the system shares out the rest. */
export const PICKS_EACH = 2;
/** Whose turn it is. The last to choose in one round is the first in the next, which is fairer. */
export function turnFor(pick: number, teams: number): number {
  const place = pick % teams;
  return Math.floor(pick / teams) % 2 ? teams - 1 - place : place;
}
/** The next names nobody in this class is using. */
export function freshNames(count: number, used: readonly string[] = []): string[] {
  const taken = new Set(used.map((name) => name.toLowerCase()));
  return Array.from({ length: count + used.length }, (_, n) => (n < NAMES.length ? `Team ${NAMES[n]}` : `Team ${n + 1}`)).filter((name) => !taken.has(name.toLowerCase())).slice(0, count);
}

/** A public page never shows a child's full name. */
export const shortName = (name: string | null): string => {
  const [first = 'Friend', ...rest] = (name ?? '').trim().split(/\s+/).filter(Boolean);
  return rest.length ? `${first} ${rest[rest.length - 1][0].toUpperCase()}.` : first;
};
