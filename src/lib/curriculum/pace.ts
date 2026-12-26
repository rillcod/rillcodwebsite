/**
 * Whether learners get time to learn. A big idea needs two weeks: one to see it, change it and add
 * to it, and one to use it in something of their own. Three new ones in three weeks leaves a class
 * that has met everything and can do nothing.
 */
import { weekKind } from '@/lib/academic/term-scheme';
import { ideaFor, type Idea } from '@/lib/practice/code-questions';

const BIG: Partial<Record<Idea, string>> = {
  choose: 'decisions', loops: 'loops', functions: 'functions', lists: 'lists', dictionary: 'dictionaries', files: 'files', errors: 'errors', objects: 'objects',
  repeat: 'loops', event: 'events', score: 'scores and decisions', ownBlock: 'own blocks',
};

export const PACE_RULE =
  'PACE: teach no more than three big ideas in a term, such as decisions, loops, functions, lists, dictionaries, files or objects. Each big idea takes two lesson weeks. The first week learners see it work, change it and add to it. The second week they use it in something useful of their own, and the topic name says what they make. A lesson week left over brings the ideas together for the term project. Move anything that does not fit to a later term.';

type Week = { week?: unknown; topic?: unknown; title?: unknown; subtopics?: unknown };
/** The first run of three or more lesson weeks that each start a different big idea. */
export function crammedWeeks(weeks: readonly Week[], course = ''): { weeks: number[]; words: string } | null {
  let run: Array<{ week: number; idea: string }> = [];
  const long = () => run.length >= 3;
  for (const row of [...weeks].sort((a, b) => Number(a.week) - Number(b.week))) {
    const topic = String(row.topic ?? row.title ?? '');
    if (!topic || weekKind(row as Record<string, unknown>, topic) !== 'lesson') continue;
    // "Loops Again" is practice, not a new idea.
    const found = /\b(again|refresher|recap|revision)\b/i.test(topic) ? null : ideaFor({ topic, course }, 'older');
    const idea = found && BIG[found];
    if (idea && !run.some((item) => item.idea === idea)) { run.push({ week: Number(row.week), idea }); continue; }
    if (long()) break;
    run = idea ? [{ week: Number(row.week), idea }] : [];
  }
  if (!long()) return null;
  const list = (items: Array<string | number>) => `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
  const at = run.map((item) => item.week);
  return { weeks: at, words: `Weeks ${list(at)} each start a new big idea: ${list(run.map((item) => item.idea))}. Give each one two weeks` };
}
