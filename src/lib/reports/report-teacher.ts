/** The class's own teacher, as the classes list sends it. */
export function classTeacherName(cls: unknown): string {
  const joined = (cls as { portal_users?: unknown } | null | undefined)?.portal_users;
  const one = (Array.isArray(joined) ? joined[0] : joined) as { full_name?: string | null } | null | undefined;
  return one?.full_name?.trim() ?? '';
}

/**
 * The teacher's name to put on a new result. A teacher puts their own. When the office writes, the result
 * is still the class teacher's: the office's name never goes on it, and a class with no teacher stays blank.
 */
export function teacherForReport({ office, ownName, cls, already }: { office: boolean; ownName?: string | null; cls?: unknown; already?: string | null }): string {
  const kept = already?.trim() ?? '';
  if (!office) return kept || (ownName?.trim() ?? '');
  return kept && kept !== ownName?.trim() ? kept : classTeacherName(cls);
}
