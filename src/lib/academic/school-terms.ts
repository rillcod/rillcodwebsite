/** Which school term is it. Plain dates only, so a screen can use it as safely as the server. */
export type TurnoverTerm = { id: string; academic_year: string; term_label: string; term_number: number; start_date: string | null; end_date: string | null };

/** Terms with dates, earliest first. */
export const calendarOrder = <T extends { start_date: string | null }>(terms: readonly T[]): T[] =>
  terms.filter((term) => !!term.start_date).sort((a, b) => a.start_date!.localeCompare(b.start_date!));

/** The term that today falls inside. Null in a holiday: nothing moves until the new term opens. */
export function openTerm(terms: readonly TurnoverTerm[], today: string): TurnoverTerm | null {
  return terms.find((term) => !!term.start_date && !!term.end_date && term.start_date <= today && today <= term.end_date) ?? null;
}
