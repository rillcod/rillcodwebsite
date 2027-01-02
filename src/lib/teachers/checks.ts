/**
 * What the office checks about a teacher before they teach children. Families read `family` only when every
 * teacher of that class has the check on record, so the website can never say more than what was done.
 */
export const CHECKS = [
  { kind: 'identity', office: 'I saw their ID (NIN, passport, voter’s card or driver’s licence)', family: 'We have seen their ID' },
  { kind: 'references', office: 'I spoke to two people who know them and their work', family: 'We have spoken to two people who know them' },
  { kind: 'child_rules', office: 'They signed our rules for keeping children safe', family: 'They have signed our rules for keeping children safe' },
  { kind: 'trained', office: 'I watched them teach a full lesson', family: 'We have watched them teach before they took a class' },
] as const;
export type CheckKind = (typeof CHECKS)[number]['kind'];
export type Check = { kind: CheckKind; done_on: string; note: string };
export const isCheckKind = (value: unknown): value is CheckKind => CHECKS.some((c) => c.kind === value);

/** What may be said about a group of teachers: only what is true of every one of them. */
export function trueOfAll(teacherIds: readonly string[], rows: ReadonlyArray<{ teacher_id: string; kind: string }>): string[] {
  if (!teacherIds.length) return [];
  const has = new Set(rows.map((r) => `${r.teacher_id}:${r.kind}`));
  return CHECKS.filter((c) => teacherIds.every((id) => has.has(`${id}:${c.kind}`))).map((c) => c.family);
}

export function checksProblem(value: unknown, today: string): { checks: Check[] } | { problem: string } {
  if (!Array.isArray(value) || value.length > CHECKS.length) return { problem: 'The checks are not right.' };
  const checks: Check[] = [];
  for (const row of value as Array<Record<string, unknown>>) {
    if (!isCheckKind(row?.kind) || checks.some((c) => c.kind === row.kind)) return { problem: 'The checks are not right.' };
    const day = String(row.done_on ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day)) || day > today) return { problem: 'Each check needs the day it was done, today or earlier.' };
    checks.push({ kind: row.kind, done_on: day, note: String(row.note ?? '').trim().slice(0, 500) });
  }
  return { checks };
}
