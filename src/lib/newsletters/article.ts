import { newsletterPlainText } from '@/lib/newsletter-markdown';

/** Ideas parents and school owners really search for. Pressing one only fills the box; a person still edits it. */
export const ARTICLE_IDEAS = [
  'How a child in primary school can start coding at home',
  'Scratch or Python: which should a child learn first?',
  'Is AI safe for children? What parents should know',
  'What children can really build with AI',
  'How a school can start coding lessons with the computers it already has',
];

/** The address of an article, from its title. Short enough to read in a message. */
export function articleSlug(title: string): string {
  const words = title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f’']/g, '').match(/[a-z0-9]+/g) ?? [];
  let slug = '';
  for (const word of words) { if (slug && slug.length + word.length > 69) break; slug = slug ? `${slug}-${word}` : word.slice(0, 70); }
  return slug || 'article';
}

/** The first real sentences, for the list, Google and posts. Headings are skipped and a word is never cut. */
export function articleIntro(content: string, most = 155): string {
  const lines = content.split('\n').map((line) => line.trim()).filter((line) => line && !/^(#{1,6}\s|---+$)/.test(line) && !/^(dear|hello|hi)\b.{0,50},$/i.test(line));
  const text = newsletterPlainText(lines.join('\n')).replace(/\s+/g, ' ');
  if (text.length <= most) return text;
  const cut = text.slice(0, most - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 1)).replace(/[\s,;:.–-]+$/, '')}…`;
}

const FEWEST_WORDS = 120;
/** What must be put right before the public can read it. Null when it is ready. */
export function articleProblem(title: string, content: string): string | null {
  if (!title.trim()) return 'Give the article a title first.';
  if (/\[[^\]\n]+\](?!\()/.test(`${title}\n${content}`)) return 'Fill in the gaps in [square brackets] first.';
  if (newsletterPlainText(content).split(/\s+/).filter(Boolean).length < FEWEST_WORDS) return `This is too short for an article. Write at least ${FEWEST_WORDS} words.`;
  // No body has accredited the curriculum, so a page anyone can read must not say so.
  if (/\baccredited\b/i.test(`${title}\n${content}`)) return 'Please take out the word “accredited”. We do not say it to the public.';
  return null;
}
