import { describe, expect, it } from 'vitest';
import { handoverTeacherWork, unassignTeacherClasses } from './handover';

type CallRecord = { table: string; op: string; payload?: any; filters: Array<[string, any]> };

function makeMockAdmin(existingTeacherSchools: string[] = [], repSchoolId: string | null = null) {
  const calls: CallRecord[] = [];
  const admin = {
    from(table: string) {
      const rec: CallRecord = { table, op: 'select', filters: [] };
      const chain: any = {
        select() {
          rec.op = 'select';
          return chain;
        },
        insert(payload: any) {
          rec.op = 'insert';
          rec.payload = payload;
          calls.push(rec);
          return Promise.resolve({ data: payload, error: null });
        },
        update(payload: any) {
          rec.op = 'update';
          rec.payload = payload;
          calls.push(rec);
          return chain;
        },
        eq(col: string, val: any) {
          rec.filters.push([`eq:${col}`, val]);
          return chain;
        },
        in(col: string, val: any) {
          rec.filters.push([`in:${col}`, val]);
          return chain;
        },
        maybeSingle() {
          calls.push(rec);
          if (table === 'portal_users') {
            return Promise.resolve({ data: { school_id: repSchoolId }, error: null });
          }
          return Promise.resolve({ data: null, error: null });
        },
        then(resolve: any, reject?: any) {
          if (rec.op === 'select' && table === 'teacher_schools') {
            calls.push(rec);
            return Promise.resolve({
              data: existingTeacherSchools.map((school_id) => ({ school_id })),
              error: null,
            }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        },
      };
      return chain;
    },
  };
  return { admin, calls };
}

describe('teacher handover engine', () => {
  it('auto-deploys replacement teacher to missing schools and moves classes, learners, reports, lessons, and batches', async () => {
    const { admin, calls } = makeMockAdmin(['school-1'], null);
    const result = await handoverTeacherWork(admin, {
      outgoingTeacherId: 'teacher-old',
      replacementTeacherId: 'teacher-new',
      classIds: ['cls-1', 'cls-2'],
      schoolIds: ['school-1', 'school-2'],
      nowIso: '2026-08-01T00:00:00.000Z',
    });

    expect(result).toEqual({ classesMoved: 2, schoolsSynced: 2 });

    // Only missing school-2 should be inserted into teacher_schools
    const tsInsert = calls.find((c) => c.table === 'teacher_schools' && c.op === 'insert');
    expect(tsInsert?.payload).toEqual([{ teacher_id: 'teacher-new', school_id: 'school-2' }]);

    // Classes moved
    const clsUpdate = calls.find((c) => c.table === 'classes' && c.op === 'update');
    expect(clsUpdate?.payload.teacher_id).toBe('teacher-new');
    expect(clsUpdate?.filters).toContainEqual(['in:id', ['cls-1', 'cls-2']]);

    // Students' primary_teacher_id moved
    const stuUpdate = calls.find(
      (c) => c.table === 'portal_users' && c.op === 'update' && c.payload.primary_teacher_id === 'teacher-new',
    );
    expect(stuUpdate).toBeTruthy();

    // Reports, lesson plans, and registration batches moved
    expect(calls.some((c) => c.table === 'student_progress_reports' && c.op === 'update')).toBe(true);
    expect(calls.some((c) => c.table === 'lesson_plans' && c.op === 'update')).toBe(true);
    expect(calls.some((c) => c.table === 'registration_batches' && c.op === 'update')).toBe(true);
  });

  it('scopes report handover to one school when scopedSchoolId is provided', async () => {
    const { admin, calls } = makeMockAdmin([], 'school-a');
    await handoverTeacherWork(admin, {
      outgoingTeacherId: 'teacher-old',
      replacementTeacherId: 'teacher-new',
      classIds: ['cls-a'],
      schoolIds: ['school-a'],
      scopedSchoolId: 'school-a',
    });

    const reportUpdate = calls.find((c) => c.table === 'student_progress_reports' && c.op === 'update');
    expect(reportUpdate?.filters).toContainEqual(['eq:school_id', 'school-a']);
    // Global lesson_plans and registration_batches should NOT be moved in a single-school swap
    expect(calls.some((c) => c.table === 'lesson_plans' && c.op === 'update')).toBe(false);
    expect(calls.some((c) => c.table === 'registration_batches' && c.op === 'update')).toBe(false);
  });

  it('cleanly detaches classes and learners without deleting records', async () => {
    const { admin, calls } = makeMockAdmin();
    const res = await unassignTeacherClasses(admin, ['cls-1']);
    expect(res).toEqual({ classesDetached: 1 });
    const clsUpdate = calls.find((c) => c.table === 'classes' && c.op === 'update');
    expect(clsUpdate?.payload.teacher_id).toBeNull();
    const stuUpdate = calls.find((c) => c.table === 'portal_users' && c.op === 'update');
    expect(stuUpdate?.payload.primary_teacher_id).toBeNull();
  });
});
