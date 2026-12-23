import type { ReportFilter } from './report-status';

export type CardStatusFilter = 'all' | 'active' | 'unissued' | 'revoked' | 'expired';

export type CardSearch = {
  /** Every word must be found somewhere on the person. */
  words: string[];
  /** Status words typed in the box, e.g. "jss 2 no card". */
  card: Exclude<CardStatusFilter, 'all'> | null;
  report: Exclude<ReportFilter, 'all'> | null;
};

export type SearchablePerson = {
  name?: string | null;
  email?: string | null;
  code?: string | null;
  schools?: Array<string | null | undefined>;
  classes?: Array<string | null | undefined>;
};

const plain = (v: string | null | undefined) => (v ?? '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const compact = (v: string | null | undefined) => plain(v).replace(/[^a-z0-9]/g, '');

const REPORT_WORDS: Array<[RegExp, NonNullable<CardSearch['report']>]> = [
  [/\b(?:no|without(?: an?)?|missing)\s+(?:results?|reports?)\b/g, 'no_report'],
  [/\bdrafts?(?:\s+(?:results?|reports?))?\b/g, 'draft'],
  [/\bpublished(?:\s+(?:results?|reports?))?\b/g, 'published'],
];
const CARD_WORDS: Array<[RegExp, NonNullable<CardSearch['card']>]> = [
  [/\b(?:(?:no|without(?: an?)?|missing|needs?(?: an?)?)\s+cards?|not\s+issued|unissued)\b/g, 'unissued'],
  [/\b(?:revoked|cancelled)(?:\s+cards?)?\b/g, 'revoked'],
  [/\bexpired(?:\s+cards?)?\b/g, 'expired'],
  [/\bissued(?:\s+cards?)?\b/g, 'active'],
];
const FILLER = new Set(['in', 'at', 'with', 'and', 'from']);
const LEVEL = '(?:jss|js|sss|ss|basic|primary|pry|grade|year|nursery|kg)';

/** Turns "jss 2 draft" into class words plus a "has a draft" filter. */
export function parseCardSearch(query: string): CardSearch {
  let text = plain(query);
  let report: CardSearch['report'] = null;
  let card: CardSearch['card'] = null;
  for (const [pattern, value] of REPORT_WORDS) {
    text = text.replace(pattern, () => { report ??= value; return ' '; });
  }
  for (const [pattern, value] of CARD_WORDS) {
    text = text.replace(pattern, () => { card ??= value; return ' '; });
  }
  // "jss 2" is one class, not the word "jss" and any "2" in an email address.
  text = text.replace(new RegExp(`\\b(${LEVEL})[\\s-]+(\\d+)`, 'g'), '$1$2');
  const parts = text.split(/[\s,]+/).filter(Boolean);
  // The last word may be half typed ("and" on the way to "Andrew"), so keep it.
  const words = parts.filter((w, i) => i === parts.length - 1 || !FILLER.has(w));
  return { words, card, report };
}

function hasWord(person: SearchablePerson, word: string): boolean {
  const bare = compact(word);
  if (!bare) return true;
  const classes = person.classes ?? [];
  if (new RegExp(`^${LEVEL}\\d+[a-z]?$`).test(bare)) {
    // "basic1" must not bring back Basic 10.
    const exact = new RegExp(`${bare}(?!\\d)`);
    return classes.some((c) => exact.test(compact(c)));
  }
  if (plain(person.name).includes(word)) return true;
  if (classes.some((c) => plain(c).includes(word) || (bare.length > 2 && compact(c).includes(bare)))) return true;
  if (bare.length < 3) return false;
  if (compact(person.name).includes(bare)) return true;
  if ((person.schools ?? []).some((s) => plain(s).includes(word))) return true;
  if (plain(person.email).includes(word)) return true;
  // Card codes are random letters: "ada" would match strangers, so ask for more.
  return (bare.startsWith('rc') || /\d/.test(bare) || bare.length >= 6) && compact(person.code).includes(bare);
}

export function matchesCardSearch(person: SearchablePerson, search: CardSearch): boolean {
  return search.words.every((word) => hasWord(person, word));
}
