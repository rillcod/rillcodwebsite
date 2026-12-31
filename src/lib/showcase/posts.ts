import { brandContact } from '@/config/brand';

/** Where a post can go. YouTube takes only videos, so it is not here. */
export const PLACES = ['whatsapp', 'tiktok', 'instagram', 'facebook', 'x', 'threads', 'linkedin'] as const;
export type Place = (typeof PLACES)[number];
/** The most letters each place takes. */
export const MOST: Partial<Record<Place, number>> = { x: 280, threads: 500, instagram: 2200, tiktok: 2200, linkedin: 3000 };

/**
 * Ready-made words for WhatsApp and our social media pages, written from what is on record. No AI, so nothing is
 * made up. No learner is ever named. A person reads each post and shares it. Nothing is sent by itself.
 */
export type Post = { heading: string; line: string; words: Record<Place, string> };
export type Work = { kind: 'film' | 'site' | 'photo' | 'video'; title: string; about: string; school: string; link: string };
export type Results = { school: string | null; term: string; learners: number; strong: number; schools: number; courses: string[] };
/** Fewer learners than this and people could guess who they are. */
export const FEWEST = 10;

const ASK = `Want this in your child’s school? Write to us on WhatsApp: ${brandContact.phoneShort}`;
const WRITE = `Write to us on WhatsApp: ${brandContact.phoneShort}`;
const TAGS = '#Rillcod #CodingForKids #STEMNigeria #LearnToCode';
const ending = (words: string) => (/[.!?]$/.test(words) ? words : `${words}.`);
const post = (heading: string, line: string, body: string[], link: string, ask = ASK): Post => ({
  heading, line, words: wordsFor(heading, body.filter(Boolean), link, ask),
});

/** Letters as X and Threads count them: any link is 23 on X. */
export const lettersIn = (text: string, place: Place): number => [...(place === 'x' ? text.replace(/https?:\/\/\S+/g, 'x'.repeat(23)) : text)].length;

function wordsFor(heading: string, body: string[], link: string, ask: string): Record<Place, string> {
  const join = (...parts: string[]) => parts.filter(Boolean).join('\n\n');
  // A link in the words of an Instagram or TikTok post cannot be pressed.
  const plain = join(heading, ...body, ask, brandContact.web, TAGS);
  const linked = join(heading, ...body, link && `See it here: ${link}`, ask, TAGS);
  /** Short places keep whole sentences and drop the last ones, and never lose the link. */
  const short = (place: Place) => {
    const end = `${link || brandContact.siteUrl}\n#Rillcod #CodingForKids`;
    const most = MOST[place]!;
    const sentences = body.flatMap((part) => part.match(/[^.!?\n]+[.!?”]*/g) ?? []).map((part) => part.trim()).filter(Boolean);
    let said = '';
    for (const one of sentences) { const longer = said ? `${said} ${one}` : one; if (lettersIn(join(heading, longer, end), place) > most) break; said = longer; }
    return join(heading, said, end);
  };
  return {
    whatsapp: join(`*${heading}*`, ...body, link && `See it here: ${link}`, ask),
    instagram: plain, tiktok: plain, facebook: linked, linkedin: linked, x: short('x'), threads: short('threads'),
  };
}

const words = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z]+/g) ?? [];
/** Does this text hold part of a learner's name? Names of three letters or more count. */
export function namesIn(text: string, people: readonly string[]): boolean {
  const said = new Set(words(text));
  return people.some((name) => words(name).some((part) => part.length > 2 && said.has(part)));
}

const MADE: Record<Work['kind'], { heading: string; says: string }> = {
  film: { heading: 'Our learners made a film', says: 'They planned it, made it and put it together themselves.' },
  site: { heading: 'Our learners built a website', says: 'They wrote the code themselves, and you can open it on your phone.' },
  photo: { heading: 'Our learners at work', says: 'This is what learning by doing looks like.' },
  video: { heading: 'Our learners at work', says: 'This is what learning by doing looks like.' },
};
/** A post about one piece of work. Words that hold a learner's name are left out. */
export function workPost(work: Work, people: readonly string[]): Post {
  const { heading, says } = MADE[work.kind];
  const title = work.title && !namesIn(work.title, people) ? work.title : '';
  const about = work.about && !namesIn(work.about, people) ? ending(work.about) : '';
  const line = title || heading;
  return post(heading, line, [[title && `“${title}”`, work.school && `from ${work.school}`].filter(Boolean).join(' '), about, says], work.link);
}

const list = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
/** A post about a term's results, in numbers only. Null when too few learners have a result. */
export function resultsPost(facts: Results): Post | null {
  if (facts.learners < FEWEST) return null;
  const who = facts.school ? `at ${facts.school}` : facts.schools > 1 ? `in ${facts.schools} schools` : '';
  const line = `${facts.learners} learners finished ${facts.term}`;
  // Said only when it is something to be proud of, and only as it is.
  const strong = facts.strong * 2 >= facts.learners ? `${facts.strong} of them scored 70 or more.` : '';
  return post('Our learners did it!', line, [`${facts.learners} learners ${who ? `${who} ` : ''}finished ${facts.term} and have their results.`, strong, facts.courses.length ? `They worked on ${list(facts.courses.slice(0, 4))}.` : '', 'Well done to every one of them, their teachers and their parents.'], '');
}

/** A post that sends people to an article on our website. */
export const articlePost = (title: string, intro: string, link: string): Post => post(title, title, [intro], link, WRITE);
/** A post in the office's own words. */
export const ownPost = (heading: string, words: string, link = ''): Post => post(heading.trim(), heading.trim(), words.split(/\n{2,}/).map((part) => part.trim()), link.trim(), WRITE);
