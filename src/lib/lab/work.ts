/** What a learner can make in the Playground, and how it is kept: by term, newest first. */
export type PlayLanguage = 'scratch' | 'python' | 'html' | 'javascript' | 'robotics';
export const PLAY_LANGUAGES: ReadonlyArray<{ id: PlayLanguage; name: string; about: string; file: string }> = [
  { id: 'scratch', name: 'Scratch blocks', about: 'Put blocks together and watch them move', file: 'txt' },
  { id: 'python', name: 'Python', about: 'Write programs that ask, count and decide', file: 'py' },
  { id: 'html', name: 'Web page', about: 'Build a page people can open on a phone', file: 'html' },
  { id: 'javascript', name: 'JavaScript', about: 'Make web pages think', file: 'js' },
  { id: 'robotics', name: 'Robot', about: 'Tell a robot where to drive and draw', file: 'py' },
];
export const isPlayLanguage = (value: unknown): value is PlayLanguage => PLAY_LANGUAGES.some((one) => one.id === value);
export const languageName = (id: string) => PLAY_LANGUAGES.find((one) => one.id === id)?.name ?? id;

export type Term = { id: string; term_label: string; academic_year: string; start_date: string; end_date: string };
export const termName = (term: Pick<Term, 'term_label' | 'academic_year'>) => `${term.term_label} ${term.academic_year}`;

/** The term a day belongs to. Holidays count with the term that has just ended. */
export function termOf(day: string, terms: readonly Term[]): Term | null {
  const date = day.slice(0, 10);
  return [...terms].filter((term) => term.start_date <= date).sort((a, b) => b.start_date.localeCompare(a.start_date))[0] ?? null;
}

/** "First Term 2026/2027, week 5", or what comes next when school is closed. */
export function whereWeAre(today: string, terms: readonly Term[]): { term: Term | null; says: string } {
  const term = termOf(today, terms);
  if (!term) return { term: null, says: '' };
  if (today.slice(0, 10) <= term.end_date) {
    const start = new Date(`${term.start_date}T00:00:00Z`), now = new Date(`${today.slice(0, 10)}T00:00:00Z`);
    const monday = (date: Date) => date.getTime() - ((date.getUTCDay() + 6) % 7) * 86_400_000;
    return { term, says: `${termName(term)}, week ${Math.floor((monday(now) - monday(start)) / 604_800_000) + 1}` };
  }
  const next = [...terms].filter((one) => one.start_date > today.slice(0, 10)).sort((a, b) => a.start_date.localeCompare(b.start_date))[0];
  const begins = next && new Date(`${next.start_date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  return { term, says: next ? `Holiday. ${termName(next)} begins on ${begins}` : `${termName(term)} has ended` };
}

/** Work under the term it was started in, this term first. */
export function byTerm<T extends { created_at: string }>(rows: readonly T[], terms: readonly Term[]): Array<{ key: string; name: string; rows: T[] }> {
  const groups = new Map<string, { key: string; name: string; rows: T[] }>();
  for (const row of [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const term = termOf(row.created_at, terms);
    const key = term?.id ?? 'before';
    if (!groups.has(key)) groups.set(key, { key, name: term ? termName(term) : 'Earlier', rows: [] });
    groups.get(key)!.rows.push(row);
  }
  return [...groups.values()];
}

export type LessonCode = { language: PlayLanguage; code: string };
const NAMES: Record<string, PlayLanguage> = { python: 'python', py: 'python', javascript: 'javascript', js: 'javascript', html: 'html', scratch: 'scratch', blocks: 'scratch', robotics: 'robotics' };

/** The code a lesson teaches, from its pages and its notes, so practice begins from what was taught. */
export function codeIn(lesson: { content_layout?: unknown; lesson_notes?: string | null }, most = 4): LessonCode[] {
  const found: LessonCode[] = [];
  const add = (language: unknown, code: unknown) => {
    const name = NAMES[String(language ?? '').toLowerCase()];
    const text = typeof code === 'string' ? code.trim() : '';
    if (name && text.length > 12 && !found.some((one) => one.code === text)) found.push({ language: name, code: text });
  };
  for (const block of Array.isArray(lesson.content_layout) ? (lesson.content_layout as Array<Record<string, any>>) : []) {
    if (block?.type === 'code') add(block.language, block.content ?? block.code);
    else if (block?.type === 'scratch' && Array.isArray(block.blocks)) add('scratch', block.blocks.filter((line: unknown) => typeof line === 'string').join('\n'));
    else if (block?.type === 'activity' && block.is_coding) add(block.language, block.initialCode);
  }
  for (const [, language, code] of String(lesson.lesson_notes ?? '').matchAll(/```(\w+)\r?\n([\s\S]*?)```/g)) add(language, code);
  return found.slice(0, most);
}

/** How coding work is handed in. The hand-in page reads the same shape back. */
export const handInText = (code: string, output: string, understood = '') => `\`\`\`\n${code.trim()}\n\`\`\`\n\n${output.trim() ? `Output:\n${output.trim()}\n\n` : ''}${understood}`;
/** The code inside handed-in work. Older work named the language after the marks. */
export const codeHandedIn = (text: string | null | undefined): string | null => /```[a-z]*\n([\s\S]*?)\n```/.exec(String(text ?? ''))?.[1] ?? null;
