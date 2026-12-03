import { describe, expect, it } from 'vitest';
import { buildSchoolTermReadiness } from './term-readiness';

describe('buildSchoolTermReadiness', () => {
  it('groups schools, computes completion percentages, and prioritizes schools with waiting drafts', () => {
    const students = [
      { id: 's1', school_id: 'sch-a', school: 'Alpha Academy', teacher: 'Mr. Ade' },
      { id: 's2', school_id: 'sch-a', school: 'Alpha Academy', teacher: 'Mr. Ade' },
      { id: 's3', school_id: 'sch-b', school: 'Beta College', teacher: 'Ms. Chioma' },
      { id: 's4', school_id: 'sch-b', school: 'Beta College', teacher: 'Ms. Chioma' },
      { id: 's5', school_id: 'sch-c', school: 'Crown High', teacher: 'Mr. Musa' },
    ];
    const reportsMap = {
      s1: { is_published: true },
      s2: { is_published: true },
      s3: { is_published: false }, // draft waiting
      s4: undefined, // pending
      s5: undefined, // pending
    };

    const summary = buildSchoolTermReadiness({
      students,
      reportsMap,
      resolveSchoolName: (s) => s.school,
      resolveTeacherName: (s) => s.teacher,
    });

    expect(summary.totals).toEqual({
      schoolCount: 3,
      schoolsComplete: 1,
      totalStudents: 5,
      published: 2,
      drafts: 1,
      pending: 2,
      completionPct: 40,
    });
    // Beta College (has draft waiting) first, then Crown High (unfinished), then Alpha Academy (100% done)
    expect(summary.schools.map((r) => r.schoolName)).toEqual([
      'Beta College',
      'Crown High',
      'Alpha Academy',
    ]);
    expect(summary.schools[0]).toMatchObject({
      published: 0,
      drafts: 1,
      pending: 1,
      teachers: ['Ms. Chioma'],
    });
    expect(summary.schools[2].completionPct).toBe(100);
  });
});
