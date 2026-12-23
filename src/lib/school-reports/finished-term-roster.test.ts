import { describe, expect, it } from 'vitest';
import { loadSchoolReportRoster } from './loaders/roster';

function database(tables: Record<string, any[]>) {
  return {
    from(table: string) {
      let rows = tables[table] ?? [];
      const chain: any = {
        select: () => chain, or: () => chain, not: () => chain, order: () => chain,
        neq: (key: string, value: unknown) => { rows = rows.filter((row) => row[key] !== value); return chain; },
        eq: (key: string, value: unknown) => { rows = rows.filter((row) => row[key] === value); return chain; },
        in: (key: string, values: unknown[]) => { rows = rows.filter((row) => values.includes(row[key])); return chain; },
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        range: async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null }),
        then: (done: any, fail: any) => Promise.resolve({ data: rows, error: null }).then(done, fail),
      };
      return chain;
    },
  } as any;
}

const learner = (id: string, class_id: string, extra: object = {}) => ({
  id, full_name: id, class_id, school_id: 'sch', section_class: null, grade: 'Basic 5', role: 'student',
  is_active: true, is_deleted: false, created_at: '2026-05-01T00:00:00Z', metadata: {}, ...extra,
});
const register = (student_id: string, school_id = 'sch') => ({
  student_id, class_id: 'old', class_name: 'Sunflower Basic 1-6', term_id: 'third', school_id, status: 'active',
});
const tables = (term: object) => ({
  academic_terms: [{ id: 'third', term_label: 'Third Term', academic_year: '2025/2026', end_date: '2026-08-05', is_current: false, ...term }],
  classes: [
    { id: 'old', name: 'Renamed since', school_id: 'sch', teacher_id: 't' },
    { id: 'new', name: 'Sunflower JSS 1-3', school_id: 'sch', teacher_id: 't' },
  ],
  portal_users: [learner('moved', 'new'), learner('left', 'old', { is_active: false }), learner('joined-later', 'new'), learner('elsewhere', 'x', { school_id: 'other' })],
  class_term_rosters: [register('moved'), register('left'), register('elsewhere', 'other')],
  student_progress_reports: [],
});
const load = (term: object = {}) =>
  loadSchoolReportRoster(database(tables(term)), 'sch', 'now', { academicTermId: 'third', academicYear: '2025/2026' });

describe('school report for a finished term', () => {
  it('lists who was there then, in the class they had then', async () => {
    const { studentIds, data } = await load();
    expect([...studentIds].sort()).toEqual(['left', 'moved']);
    expect(data.studentRows.every((row) => row.class_id === 'old')).toBe(true);
    expect(data.classNameById.get('old')).toBe('Sunflower Basic 1-6');
  });

  it('keeps today\'s list for the running term', async () => {
    const { studentIds } = await load({ is_current: true });
    expect(studentIds).toContain('joined-later');
    expect(studentIds).not.toContain('left');
  });
});
