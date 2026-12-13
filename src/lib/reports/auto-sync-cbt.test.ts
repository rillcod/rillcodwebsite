import { describe, expect, it } from 'vitest';
import { syncCbtScoreToDraftReport } from './auto-sync-cbt';

function makeMockAdmin(opts: {
  existingReport?: Record<string, any> | null;
}) {
  const calls: Array<{ table: string; op: string; payload?: any }> = [];
  const admin = {
    from(table: string) {
      return {
        select() {
          const chain: any = {
            eq() { return chain; },
            limit() {
              if (table === 'student_progress_reports') {
                return Promise.resolve({ data: opts.existingReport ? [opts.existingReport] : [] });
              }
              return chain;
            },
            maybeSingle() {
              if (table === 'portal_users') {
                return Promise.resolve({
                  data: { id: 'stu-1', full_name: 'Ada Obi', school_id: 'sch-1', school_name: 'Demo School', class_id: 'cls-1', section_class: 'JSS 1' },
                });
              }
              if (table === 'academic_terms') {
                return Promise.resolve({
                  data: { id: 'term-1', academic_year: '2026/2027', term_label: 'First Term' },
                });
              }
              if (table === 'courses') {
                return Promise.resolve({ data: { title: 'Python Coding' } });
              }
              return Promise.resolve({ data: null });
            },
          };
          return chain;
        },
        update(payload: any) {
          calls.push({ table, op: 'update', payload });
          const chain: any = {
            eq() { return chain; },
            then(resolve: any) { return Promise.resolve({ error: null }).then(resolve); },
          };
          return chain;
        },
        insert(payload: any) {
          calls.push({ table, op: 'insert', payload });
          return Promise.resolve({ error: null });
        },
      };
    },
  };
  return { admin, calls };
}

describe('syncCbtScoreToDraftReport', () => {
  it('never overwrites an already-published report', async () => {
    const { admin, calls } = makeMockAdmin({
      existingReport: { id: 'rep-1', is_published: true, calculation_mode: 'automatic', engagement_metrics: {} },
    });
    const res = await syncCbtScoreToDraftReport(admin, {
      studentId: 'stu-1',
      examRow: { id: 'ex-1', title: 'Term 1 Exam', course_id: 'crs-1' },
      scorePercent: 85,
    });
    expect(res).toEqual({ action: 'skipped', reason: 'already_published', paperKind: 'examination' });
    expect(calls).toHaveLength(0);
  });

  it('never overwrites a manually entered paper on a manual-mode draft', async () => {
    const { admin, calls } = makeMockAdmin({
      existingReport: {
        id: 'rep-1',
        is_published: false,
        calculation_mode: 'manual',
        engagement_metrics: { examination_earned: 48, examination_max: 60 },
      },
    });
    const res = await syncCbtScoreToDraftReport(admin, {
      studentId: 'stu-1',
      examRow: { id: 'ex-1', title: 'End of Term Exam', course_id: 'crs-1' },
      scorePercent: 90,
    });
    expect(res).toEqual({ action: 'skipped', reason: 'manual_override_preserved', paperKind: 'examination' });
    expect(calls).toHaveLength(0);
  });

  it('creates an unpublished draft report when none exists and scales CBT % to paper max', async () => {
    const { admin, calls } = makeMockAdmin({ existingReport: null });
    const res = await syncCbtScoreToDraftReport(admin, {
      studentId: 'stu-1',
      examRow: { id: 'ex-1', title: '1st Test CBT', course_id: 'crs-1' },
      scorePercent: 80,
    });
    expect(res).toEqual({ action: 'created', paperKind: 'first_test' });
    expect(calls).toHaveLength(1);
    expect(calls[0].op).toBe('insert');
    expect(calls[0].payload.is_published).toBe(false);
    expect(calls[0].payload.engagement_metrics.first_test_earned).toBe(16);
    expect(calls[0].payload.engagement_metrics.first_test_max).toBe(20);
  });
});
