/** The ideas a team shares for each step, and the last report it sent to its teacher. Kept with the team's work. */
export type Said = { id: string; by: string; words: string; at: string };
export type Idea = Said & { likes: string[]; replies: Said[] };
export type Board = { closed?: boolean; chosen: Record<string, string>; ideas: Record<string, Idea[]> };
export type TeamReport = { step: string; by: string; hard: string; at: string };

const isSaid = (one: any): one is Said => ['id', 'by', 'words', 'at'].every((key) => typeof one?.[key] === 'string');
const said = (one: Said): Said => ({ id: one.id, by: one.by, words: one.words, at: one.at });
const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);

export function readBoard(value: unknown, steps: readonly string[]): Board | undefined {
  const raw = (value ?? {}) as Partial<Board>;
  const ideas = Object.fromEntries(steps.flatMap((step) => {
    const found = list(raw.ideas?.[step]).filter(isSaid).map((one: any) => ({ ...said(one), likes: list(one.likes).filter((by) => typeof by === 'string'), replies: list(one.replies).filter(isSaid).map(said) }));
    return found.length ? [[step, found]] : [];
  })) as Record<string, Idea[]>;
  const chosen = Object.fromEntries(Object.entries(raw.chosen ?? {}).filter(([step, id]) => ideas[step]?.some((one) => one.id === id)));
  return Object.keys(ideas).length || raw.closed === true ? { ...(raw.closed === true ? { closed: true } : {}), chosen, ideas } : undefined;
}
export function readReport(value: unknown, steps: readonly string[]): TeamReport | undefined {
  const raw = value as Partial<TeamReport> | null | undefined;
  return raw && steps.includes(raw.step ?? '') && typeof raw.by === 'string' && typeof raw.at === 'string'
    ? { step: raw.step!, by: raw.by, hard: typeof raw.hard === 'string' ? raw.hard : '', at: raw.at } : undefined;
}
