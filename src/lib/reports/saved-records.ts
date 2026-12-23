/** Finding a saved report again, whatever term, class or course it was filed under. */
export type SavedRecord = {
  id: string; student_id: string | null; student_name: string | null; current_name?: string | null;
  section_class: string | null; class_id: string | null; course_id: string | null; course_name: string | null;
  school_id: string | null; school_name: string | null; report_term: string | null; report_period: string | null; term_id: string | null;
  teacher_id: string | null; is_published: boolean | null; overall_score: number | null; updated_at: string | null;
};
export type RecordFilter = { query: string; session: string; status: 'all' | 'draft' | 'published'; className: string };

export const sessionLabel = (r: Pick<SavedRecord, 'report_term' | 'report_period'>) =>
  [r.report_term, r.report_period].filter(Boolean).join(' · ') || 'No term';
const flat = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Every word typed must be found somewhere, so "ada third term 2025" works. */
export function filterSavedRecords(records: readonly SavedRecord[], f: RecordFilter): SavedRecord[] {
  const words = flat(f.query).split(/[^a-z0-9/]+/).filter(Boolean);
  return records.filter((r) => {
    if (f.session && sessionLabel(r) !== f.session) return false;
    if (f.className && (r.section_class ?? '') !== f.className) return false;
    if (f.status !== 'all' && (r.is_published === true) !== (f.status === 'published')) return false;
    if (!words.length) return true;
    const hay = flat([r.student_name, r.current_name, r.section_class, r.course_name, r.school_name, r.report_term, r.report_period].filter(Boolean).join(' '));
    return words.every((w) => hay.includes(w));
  });
}

const TERM = ['first', 'second', 'third'];
const rank = (label: string) => `${label.match(/\d{4}/)?.[0] ?? '0000'}${TERM.findIndex((t) => label.toLowerCase().startsWith(t)) + 1}`;
/** Terms that have reports, newest first. */
export function recordSessions(records: readonly SavedRecord[]): string[] {
  return [...new Set(records.map(sessionLabel))].sort((a, b) => rank(b).localeCompare(rank(a)) || a.localeCompare(b));
}
