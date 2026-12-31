/**
 * A team thinks together on its own page, in class or at home. Everyone gives an idea before they
 * see the others, so the quiet ones are heard too. Then they like, reply, choose one and tell the teacher.
 */
import type { Board, Idea } from './board';
import { currentStep, isPrivate, tidyAnswer } from './team-work';
import { shortName, TEAM_KINDS, type TeamProgress } from './teams';

export type Mate = { id: string; name: string | null };
type Change = { progress?: TeamProgress; problem?: string };
type Stamp = { id: string; at: string };

const IDEAS_EACH = 3;
const REPLIES_EACH = 5;
const SHUT = 'Your teacher has closed the ideas for now.';
const MOVED = 'The team has moved on. Open the page again to see the next step.';
const GONE = 'That idea is not there any more.';

/** What a page may know a child by. It is not their full number in our records. */
export const mateKey = (id: string): string => id.slice(0, 8);

const RUDE = /\b(fuck\w*|shit\w*|bitch\w*|bastards?|assholes?|dick|pussy|porn\w*|sex(y|ual)?|nudes?|naked|slut\w*|whores?|ashawo|olosho|nigg\w*|idiots?|stupid|mumu|olodo|ode|oloshi|werey|fools?|dumb|ugly|kill (you|yourself|him|her)|i hate you|shut up)\b/;
const LINK = /https?:|www\.|\b[a-z0-9-]+\.(com|net|org|ng|io|co|me|app|link|ly)\b/;
const AWAY = /\b(snapchat|snap me|instagram|telegram|tiktok|facebook|whatsapp) (me|name|id|handle|number)\b|\b(add|follow|call|text|dm|chat) me\b|(^|\s)@[a-z0-9_.]{3,}/;
/** Why these words cannot go on the board, or null when they can. */
export function notForBoard(words: string, least = 3): string | null {
  if (words.length < least) return 'Write a little more, so your team understands.';
  const plain = words.toLowerCase().replace(/[@4]/g, (mark, at, all) => (/[a-z]/.test(all[at + 1] ?? '') && /[a-z]/.test(all[at - 1] ?? '') ? 'a' : mark)).replace(/(?<=[a-z])[1!](?=[a-z])/g, 'i').replace(/(?<=[a-z])0(?=[a-z])/g, 'o').replace(/(?<=[a-z])\$|\$(?=[a-z])/g, 's');
  if (isPrivate(words) || LINK.test(words.toLowerCase()) || AWAY.test(words.toLowerCase())) return 'Please leave out phone numbers, email addresses, links and social media names.';
  if (RUDE.test(plain)) return 'Please say it in a kind way. Some of those words are not for our team page.';
  return null;
}

const boardOf = (progress: TeamProgress): Board => progress.board ?? { chosen: {}, ideas: {} };
const withIdeas = (progress: TeamProgress, step: string, ideas: Idea[]): TeamProgress => ({ ...progress, board: { ...boardOf(progress), ideas: { ...boardOf(progress).ideas, [step]: ideas } } });
const stopped = (progress: TeamProgress, step: string): string | null => (progress.board?.closed ? SHUT : step !== currentStep(progress) ? MOVED : null);

export function addIdea(progress: TeamProgress, step: string, by: string, said: unknown, stamp: Stamp): Change {
  const words = tidyAnswer(said);
  const ideas = boardOf(progress).ideas[step] ?? [];
  const problem = stopped(progress, step) ?? notForBoard(words)
    ?? (ideas.some((one) => one.by === by && one.words.toLowerCase() === words.toLowerCase()) ? 'You have already shared this idea.' : null)
    ?? (ideas.filter((one) => one.by === by).length >= IDEAS_EACH ? `You have shared ${IDEAS_EACH} ideas. Now help your team choose one.` : null);
  return problem ? { problem } : { progress: withIdeas(progress, step, [...ideas, { ...stamp, by, words, likes: [], replies: [] }]) };
}
const change = (progress: TeamProgress, step: string, idea: unknown, by: string, to: (one: Idea) => Idea | string): Change => {
  const ideas = boardOf(progress).ideas[step] ?? [];
  const found = ideas.find((one) => one.id === idea);
  const stop = stopped(progress, step) ?? (found ? null : GONE) ?? (ideas.some((one) => one.by === by) ? null : 'Share your own idea first.');
  if (stop) return { problem: stop };
  const next = to(found!);
  return typeof next === 'string' ? { problem: next } : { progress: withIdeas(progress, step, ideas.map((one) => (one === found ? next : one))) };
};
export const likeIdea = (progress: TeamProgress, step: string, idea: unknown, by: string): Change =>
  change(progress, step, idea, by, (one) => (one.by === by ? 'This is your own idea. Like one from a teammate.' : { ...one, likes: one.likes.includes(by) ? one.likes.filter((who) => who !== by) : [...one.likes, by] }));
export function replyTo(progress: TeamProgress, step: string, idea: unknown, by: string, said: unknown, stamp: Stamp): Change {
  const words = tidyAnswer(said);
  return change(progress, step, idea, by, (one) => notForBoard(words) ?? (one.replies.filter((reply) => reply.by === by).length >= REPLIES_EACH ? 'You have replied enough here. Give the others a turn.' : { ...one, replies: [...one.replies, { ...stamp, by, words }] }));
}
/** The first step asks for the idea itself, so the one they choose is written there when that answer is still empty. */
const GOES_TO: Record<string, string> = { idea: 'does', story: 'trouble' };
export function chooseIdea(progress: TeamProgress, step: string, idea: unknown, by: string): Change {
  const { progress: same, problem } = change(progress, step, idea, by, (one) => one);
  if (!same) return { problem };
  const words = boardOf(same).ideas[step].find((one) => one.id === idea)!.words;
  const answer = GOES_TO[step];
  const work = answer && !same.work?.[step]?.[answer] ? { work: { ...same.work, [step]: { ...same.work?.[step], [answer]: words } } } : {};
  return { progress: { ...same, ...work, board: { ...boardOf(same), chosen: { ...boardOf(same).chosen, [step]: String(idea) } } } };
}
export function sendReport(progress: TeamProgress, step: string, by: string, said: unknown, at: string): Change {
  if (step !== currentStep(progress)) return { problem: MOVED };
  const hard = tidyAnswer(said);
  const problem = hard ? notForBoard(hard) : null;
  return problem ? { problem } : { progress: { ...progress, report: { step, by, hard, at } } };
}
/** The teacher takes one idea or reply away. */
export function removeSaid(progress: TeamProgress, id: string): TeamProgress {
  const board = boardOf(progress);
  const ideas = Object.fromEntries(Object.entries(board.ideas).map(([step, all]) => [step, all.filter((one) => one.id !== id).map((one) => ({ ...one, replies: one.replies.filter((reply) => reply.id !== id) }))]));
  return { ...progress, board: { ...board, ideas, chosen: Object.fromEntries(Object.entries(board.chosen).filter(([, chosen]) => chosen !== id)) } };
}
export const setClosed = (progress: TeamProgress, closed: boolean): TeamProgress => ({ ...progress, board: { ...boardOf(progress), closed } });

/** Who has shared something for this step, and who has not yet. */
export function joinedIn(progress: TeamProgress, mates: readonly Mate[], step = currentStep(progress)): { joined: Mate[]; missing: Mate[] } {
  const ideas = (step && progress.board?.ideas[step]) || [];
  const active = new Set(ideas.flatMap((one) => [one.by, ...one.likes, ...one.replies.map((reply) => reply.by)]));
  return { joined: mates.filter((one) => active.has(one.id)), missing: mates.filter((one) => !active.has(one.id)) };
}
export const chosenIdea = (progress: TeamProgress, step = currentStep(progress)): Idea | null => (step && progress.board?.ideas[step]?.find((one) => one.id === progress.board?.chosen[step])) || null;

export type BoardView = {
  closed: boolean;
  /** How many teammates have shared an idea, and how many there are. */
  shared: number; of: number;
  /** Null until this child has given an idea. */
  ideas: Array<{ id: string; name: string; mine: boolean; words: string; likes: number; liked: boolean; chosen: boolean; replies: Array<{ id: string; name: string; words: string }> }> | null;
  report: { at: string; name: string } | null;
};
/** What one child may see now. The others' ideas stay hidden until they give their own. */
export function boardFor(progress: TeamProgress, mates: readonly Mate[], who: string): BoardView {
  const step = currentStep(progress);
  const ideas = (step && progress.board?.ideas[step]) || [];
  const name = (id: string) => shortName(mates.find((one) => one.id === id)?.name ?? null);
  const open = ideas.some((one) => one.by === who) || (!!progress.board?.closed && ideas.length > 0);
  return {
    closed: !!progress.board?.closed, shared: new Set(ideas.map((one) => one.by)).size, of: mates.length,
    ideas: open ? ideas.map((one) => ({ id: one.id, name: name(one.by), mine: one.by === who, words: one.words, likes: one.likes.length, liked: one.likes.includes(who), chosen: chosenIdea(progress, step)?.id === one.id, replies: one.replies.map((reply) => ({ id: reply.id, name: name(reply.by), words: reply.words })) })) : null,
    report: progress.report && progress.report.step === step ? { at: progress.report.at, name: name(progress.report.by) } : null,
  };
}

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
const stepName = (progress: TeamProgress): string | null => TEAM_KINDS[progress.kind].steps.find(([key]) => key === currentStep(progress))?.[1] ?? null;
/** What a team shares in the class group. It praises who joined and never says who did not. It has no link, because the team's page can be written on. */
export function teamNews(team: string, progress: TeamProgress, mates: readonly Mate[]): string {
  const idea = chosenIdea(progress);
  const { joined } = joinedIn(progress, mates);
  const now = stepName(progress);
  return [`*${team}*`, `${progress.done.length} of ${TEAM_KINDS[progress.kind].steps.length} steps finished${now ? `. Now: ${now}` : '. Ready to show!'}`,
    idea && `Our idea: ${idea.words}`, joined.length > 0 && `Well done ${joined.map((one) => shortName(one.name)).join(', ')}`].filter(Boolean).join('\n');
}
/** One update about every team, for the class group. */
export function classNews(room: string, teams: ReadonlyArray<{ name: string; progress: TeamProgress; members: readonly Mate[] }>): string {
  const lines = teams.map(({ name, progress, members }) => {
    const idea = chosenIdea(progress);
    const { joined } = joinedIn(progress, members);
    const now = stepName(progress);
    return [`*${name}*: ${progress.done.length} of ${TEAM_KINDS[progress.kind].steps.length} steps finished${now ? `. Now: ${now}` : '. Ready to show!'}`, idea && `Their idea: ${idea.words}`, joined.length > 0 && `${people(joined.length)} shared ideas on this step.`].filter(Boolean).join('\n');
  });
  return [`${room}: news from our project teams`, ...lines, 'Ask your child to tell you about their part.'].join('\n\n');
}
