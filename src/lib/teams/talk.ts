/**
 * A short live talk for the teams of one class, in typed words only. It is a live session of the
 * class. A teacher opens it, and it is open only while a teacher is looking.
 */
import type { Mate } from './ideas';
import { shortName } from './teams';

export const TEAM_TALK = 'team_talk';
export const TALK_MINUTES = [10, 20, 30, 45] as const;
/** A teacher's page says it is there every few seconds. After this long without it, the talk waits. */
const AWAY_AFTER = 4 * 60_000;
/** The helper asks a question when nobody in the team has written for this long, and only a few times. */
const QUIET_AFTER = 75_000;
const HELPER_TURNS = 5;

export type TalkRow = { id: string; status: string; scheduled_at: string; duration_minutes: number; host_seen_at: string | null };
export type TalkState = 'planned' | 'open' | 'away' | 'over';
export type Talk = { id: string; state: TalkState; at: string; ends: string; minutes: number };
export type Said = { id: string; group_id?: string; student_id: string | null; kind: 'learner' | 'teacher' | 'helper'; words: string; shown_at: string };
export type Line = { id: string; name: string; mine: boolean; kind: Said['kind']; words: string; at: string };

export function talkOf(row: TalkRow | null | undefined, now: number): Talk | null {
  if (!row) return null;
  const start = Date.parse(row.scheduled_at), end = start + row.duration_minutes * 60_000;
  const state: TalkState = row.status === 'scheduled' ? 'planned' : row.status !== 'live' || now >= end ? 'over'
    : row.host_seen_at && now - Date.parse(row.host_seen_at) < AWAY_AFTER ? 'open' : 'away';
  return { id: row.id, state, at: row.scheduled_at, ends: new Date(end).toISOString(), minutes: row.duration_minutes };
}
/** Whether the helper should ask something now. Answers with which question it would be. */
export function helperTurn(lines: ReadonlyArray<{ kind: string; shown_at: string | null }>, startedAt: string, now: number): number | null {
  const asked = lines.filter((one) => one.kind === 'helper').length;
  const last = lines.at(-1);
  // It never talks to itself: somebody answers before it asks again.
  if (asked >= HELPER_TURNS || last?.kind === 'helper' || lines.some((one) => !one.shown_at)) return null;
  return now - Date.parse(last?.shown_at ?? startedAt) >= QUIET_AFTER ? asked : null;
}
export const asLines = (rows: readonly Said[], mates: readonly Mate[], who: string | null): Line[] => rows.map((row) => ({
  id: row.id, kind: row.kind, words: row.words, at: row.shown_at, mine: !!who && row.student_id === who,
  name: row.kind === 'teacher' ? 'Teacher' : row.kind === 'helper' ? 'Helper' : shortName(mates.find((one) => one.id === row.student_id)?.name ?? null),
}));
/** Adds what is new to what a page already shows. Words a teacher took away come back empty, and go. */
export function mergeLines<T extends { id: string; words: string; at: string }>(old: readonly T[], fresh: readonly T[]): T[] {
  const all = new Map(old.map((one) => [one.id, one]));
  for (const one of fresh) if (one.words) all.set(one.id, all.has(one.id) ? { ...one, at: all.get(one.id)!.at } : one); else all.delete(one.id);
  return [...all.values()].sort((a, b) => a.at.localeCompare(b.at));
}
/** Ask again from a little before the last line, so words saved at the same moment are never missed. */
export const sinceFor = (lines: ReadonlyArray<{ at: string }>): string | null => (lines.length ? new Date(Date.parse(lines[lines.length - 1].at) - 4_000).toISOString() : null);
