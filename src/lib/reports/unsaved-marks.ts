import type { MarkSplit } from '@/lib/reports/mark-split';

/** Marks typed on the class sheet but not saved yet, kept on this device so a closed tab never loses them. */
const FIELDS = ['t1', 't2', 'exam', 'classwork', 'practical', 'assignments', 'attendance'] as const;
export type MarkFields = Record<(typeof FIELDS)[number], string>;
type Row = MarkFields & { dirty: boolean; existingReport: { is_published?: boolean } | null };

const PREFIX = 'unsaved-marks:';
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

export function keepUnsavedMarks(context: string, rows: Record<string, Row>, scale: MarkSplit, now = Date.now()): void {
  const typed = Object.entries(rows).filter(([, row]) => row.dirty && !row.existingReport?.is_published);
  try {
    if (typed.length === 0) localStorage.removeItem(PREFIX + context);
    else {
      localStorage.setItem(PREFIX + context, JSON.stringify({
        at: now,
        scale,
        rows: Object.fromEntries(typed.map(([id, row]) => [id, Object.fromEntries(FIELDS.map((f) => [f, row[f] ?? '']))])),
      }));
    }
  } catch { /* storage is full or off; saving still works */ }
}

/** Puts typed marks back. A published result, and anything typed since, always wins. */
export function restoreUnsavedMarks<T extends Row>(context: string, rows: Record<string, T>, now = Date.now()): { rows: Record<string, T>; count: number; scale?: MarkSplit } {
  let count = 0;
  let scale: MarkSplit | undefined;
  const next = { ...rows };
  try {
    const saved = JSON.parse(localStorage.getItem(PREFIX + context) || 'null') as { at: number; scale?: MarkSplit; rows: Record<string, Partial<MarkFields>> } | null;
    if (saved?.scale) scale = saved.scale;
    if (!saved || now - saved.at > KEEP_MS) return { rows, count };
    for (const [id, marks] of Object.entries(saved.rows)) {
      const row = next[id];
      if (!row || row.dirty || row.existingReport?.is_published) continue;
      if (FIELDS.every((f) => (marks[f] ?? '') === (row[f] ?? ''))) continue;
      next[id] = { ...row, ...Object.fromEntries(FIELDS.map((f) => [f, String(marks[f] ?? '')])), dirty: true };
      count += 1;
    }
  } catch { return { rows, count: 0 }; }
  return count > 0 ? { rows: next, count, scale } : { rows, count };
}
