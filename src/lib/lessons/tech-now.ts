/**
 * What is really happening in technology now, from sources that write for schools and universities.
 * Lessons are linked to true, dated stories, never to something the writer remembers or makes up.
 */
export type TechStory = { title: string; about: string; url: string; source: string; date: string };

const SOURCES = [
  { name: 'Science News Explores', url: 'https://www.snexplores.org/topic/tech/feed', plus: 2 },
  { name: 'Raspberry Pi Foundation', url: 'https://www.raspberrypi.org/feed/', plus: 1 },
  { name: 'IEEE Spectrum', url: 'https://spectrum.ieee.org/feeds/topic/robotics.rss', plus: 0 },
  { name: 'MIT News', url: 'https://news.mit.edu/rss/topic/artificial-intelligence2', plus: 0 },
];
const KEEP_FOR = 12 * 60 * 60 * 1000;
const OLDEST = 120 * 24 * 60 * 60 * 1000;
/** A learner of six may read this. */
const NOT_FOR_CLASS = /\b(war|weapons?|missiles?|military|soldiers?|army|kill(s|ed|er|ing)?|murder|dead|deaths?|dies|died|suicide|sex(ual)?|porn|rape|abuse|drugs?|cannabis|alcohol|beer|gambl\w*|bet(ting)?|crypto\w*|bitcoin|lawsuits?|sued?|arrest\w*|terror\w*|bomb\w*|brain rot|elections?|president|professor (named|wins)|named head|elected|obituary|hiring|funding|seminar)\b/i;

const KINDS: Array<[RegExp, RegExp]> = [
  [/\b(ai|artificial|machine learning|prompt|film|chat|agents?|model)\b/i, /\b(ai|a\.i\.|artificial intelligence|machine learning|chatbots?|language models?|agents?)\b/i],
  [/\b(robot\w*|arduino|sensors?|motors?|micro:?bit|electronic\w*|circuits?|pictoblox|dobot)\b/i, /\b(robot\w*|sensors?|drones?|chips?|circuits?|humanoid)\b/i],
  [/\b(web\w*|html|css|javascript|sites?|pages?|buttons?)\b/i, /\b(web\w*|internet|online|apps?|browsers?|wi-?fi)\b/i],
  [/\b(python|scratch|cod\w+|loops?|lists?|functions?|variables?|data|files?|condition\w*|programs?|debug\w*|input\w*|games?)\b/i, /\b(cod(e|ing|ers?)|software|programs?|programming|computers?|data|algorithms?|apps?|games?|ai)\b/i],
];

const unescape = (words: string): string => words.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&#x([\da-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16))).replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const plain = (words: string): string => unescape(unescape(words)).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const inside = (item: string, tag: string): string => new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i').exec(item)?.[1] ?? '';

export function readFeed(xml: string, source: string, now = Date.now()): TechStory[] {
  return (xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? []).flatMap((item) => {
    const [title, about, url] = [plain(inside(item, 'title')), plain(inside(item, 'description')), plain(inside(item, 'link'))];
    const at = Date.parse(plain(inside(item, 'pubDate')));
    if (!title || !/^https:\/\//.test(url) || !Number.isFinite(at) || now - at > OLDEST || at - now > 86_400_000 || NOT_FOR_CLASS.test(`${title} ${about}`)) return [];
    return [{ title: title.slice(0, 160), about: about.slice(0, 320), url, source, date: new Date(at).toISOString().slice(0, 10) }];
  });
}

/** The newest stories that have to do with this topic, best first. Empty when none truly fits. */
export function storiesFor(topic: string, stories: TechStory[], most = 4): TechStory[] {
  const wanted = KINDS.filter(([asked]) => asked.test(topic)).map(([, told]) => told);
  const newest = Math.max(0, ...stories.map((story) => Date.parse(story.date)));
  return stories.map((story) => {
    const words = `${story.title} ${story.about}`;
    const fits = wanted.reduce((sum, told) => sum + (told.test(story.title) ? 3 : told.test(words) ? 1 : 0), 0);
    const plus = SOURCES.find((source) => source.name === story.source)?.plus ?? 0;
    return { story, score: fits ? fits + plus - (newest - Date.parse(story.date)) / (20 * 86_400_000) : -100 };
  }).filter((item) => item.score > -50).sort((a, b) => b.score - a.score).slice(0, most).map((item) => item.story);
}

let kept: { at: number; stories: TechStory[] } | null = null;
let asking: Promise<TechStory[]> | null = null;

async function load(): Promise<TechStory[]> {
  const found = await Promise.all(SOURCES.map(async ({ name, url }) => {
    try {
      const reply = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; lesson reader)', Accept: 'application/rss+xml, text/xml' }, cache: 'no-store' });
      return reply.ok ? readFeed(await reply.text(), name) : [];
    } catch { return []; }
  }));
  const stories = found.flat();
  // Keep what we had when every source is out of reach, and try again soon.
  if (stories.length || !kept) kept = { at: stories.length ? Date.now() : Date.now() - KEEP_FOR + 10 * 60_000, stories };
  return kept.stories;
}

/** Real stories for a topic. A slow or missing source never stops a lesson. */
export async function techNow(topic: string, most = 4): Promise<TechStory[]> {
  if (!kept || Date.now() - kept.at > KEEP_FOR) {
    asking ??= load().finally(() => { asking = null; });
    await asking;
  }
  return storiesFor(topic, kept?.stories ?? [], most);
}

/** "December 2026" */
export const monthOf = (date: string | number | Date): string => new Date(date).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });
