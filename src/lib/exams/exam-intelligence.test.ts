import { describe, expect, it } from 'vitest';
import { analyzeCbtExamRow, groupExamsBySchool } from './exam-intelligence';

describe('exam-intelligence smart recognition & grouping', () => {
  it('recognizes school, compact class name, lifecycle, pass rate, and smart alerts', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');
    const exam = {
      id: 'exam-1',
      title: 'First Term Python CBT',
      is_active: true,
      total_questions: 20,
      class_id: 'cls-1',
      schools: { name: 'Word of Faith Group of Schools' },
      classes: { name: 'Word of Faith · Teen Dev · JSS 2A' },
      creator_name: 'Mr. Ade',
      courses: { title: 'Python Programming' },
      cbt_sessions: [
        { id: 's1', status: 'failed', score: 25 },
        { id: 's2', status: 'failed', score: 30 },
        { id: 's3', status: 'failed', score: 20 },
      ],
    };

    const intel = analyzeCbtExamRow(exam, now);
    expect(intel.schoolName).toBe('Word of Faith Group of Schools');
    expect(intel.className).toBe('JSS 2A');
    expect(intel.teacherName).toBe('Mr. Ade');
    expect(intel.lifecycle).toBe('active');
    expect(intel.avgScore).toBe(25);
    expect(intel.passRate).toBe(0);
    expect(intel.needsAttention).toBe(true);
    expect(intel.alerts.map((a) => a.code)).toContain('low_avg_check_keys');
  });

  it('flags expired-while-active, missing class, and empty questions', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');
    const broken = {
      id: 'exam-2',
      title: 'Broken Draft',
      is_active: true,
      total_questions: 0,
      class_id: null,
      end_date: '2026-11-20T12:00:00Z',
      cbt_sessions: [],
    };

    const intel = analyzeCbtExamRow(broken, now);
    expect(intel.lifecycle).toBe('expired');
    expect(intel.needsAttention).toBe(true);
    expect(intel.alerts.map((a) => a.code)).toEqual(
      expect.arrayContaining(['empty_questions', 'expired_but_active', 'missing_class']),
    );
  });

  it('groups exams alphabetically by school with Unassigned School last', () => {
    const groups = groupExamsBySchool(
      [
        { id: '1', school: 'Unassigned School' },
        { id: '2', school: 'Zion Academy' },
        { id: '3', school: 'Alpha College' },
        { id: '4', school: 'Alpha College' },
      ],
      (item) => item.school,
    );
    expect(groups.map((g) => g.schoolName)).toEqual(['Alpha College', 'Zion Academy', 'Unassigned School']);
    expect(groups[0].items).toHaveLength(2);
  });
});
