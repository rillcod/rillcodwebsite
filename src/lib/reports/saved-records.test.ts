import { describe, expect, it } from 'vitest';
import { filterSavedRecords, recordSessions, type SavedRecord } from './saved-records';

const rec = (over: Partial<SavedRecord>) => ({ id: 'x', student_name: 'Ada Obi', section_class: 'JSS 1', course_name: 'Python', report_term: 'Third Term', report_period: '2025/2026', is_published: true, ...over }) as SavedRecord;
const all = { query: '', session: '', status: 'all' as const, className: '' };

describe('saved reports', () => {
  const rows = [rec({ id: '1' }), rec({ id: '2', report_term: 'First Term', report_period: '2026/2027', is_published: false }), rec({ id: '3', student_name: 'Old Name', current_name: 'Ṣade Bello' })];
  it('matches words from the name, class and term together', () => {
    expect(filterSavedRecords(rows, { ...all, query: 'ada third 2025' }).map((r) => r.id)).toEqual(['1']);
    expect(filterSavedRecords(rows, { ...all, query: 'sade' }).map((r) => r.id)).toEqual(['3']);
  });
  it('filters drafts and lists terms newest first', () => {
    expect(filterSavedRecords(rows, { ...all, status: 'draft' }).map((r) => r.id)).toEqual(['2']);
    expect(recordSessions(rows)).toEqual(['First Term · 2026/2027', 'Third Term · 2025/2026']);
  });
});
