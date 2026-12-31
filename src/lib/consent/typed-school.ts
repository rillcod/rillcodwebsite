/** The signs that mean "anything" in a search, taken as ordinary letters. */
export const plainSearch = (typed: string) => typed.trim().replace(/[\\%_]/g, (sign) => `\\${sign}`);

/**
 * Which school a parent meant by what they typed. Many schools share a name ("Franej",
 * "Henson"), so a short name on a school's own form means that school. Another school is
 * taken only when the words fit that one alone.
 */
export function schoolTheyMeant<T extends { id: string }>(formSchoolId: string | null | undefined, hits: readonly T[]): T | null {
  return hits.find((s) => s.id === formSchoolId) ?? (hits.length === 1 ? hits[0] : null);
}

/** The schools where the child on a form may already be: the form's own first, then the one the parent named. */
export const schoolsOfForm = (form: { school_id?: string | null; matched_school_id?: string | null }): string[] =>
  [...new Set([form.school_id, form.matched_school_id].filter((id): id is string => Boolean(id)))];
