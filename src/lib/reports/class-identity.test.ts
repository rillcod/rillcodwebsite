import { describe, expect, it } from 'vitest';
import { inferGradeFromSection, resolveReportClassIdentity } from './class-identity';

describe('resolveReportClassIdentity', () => {
  it('suppresses duplicate section when student_grade and section_class match', () => {
    const res = resolveReportClassIdentity({
      studentGrade: 'JSS 1',
      sectionClass: 'JSS 1',
    });
    expect(res.classLabel).toBe('JSS 1');
    expect(res.sectionLabel).toBeNull();
    expect(res.hasDistinctSection).toBe(false);
    expect(res.combinedLabel).toBe('JSS 1');
  });

  it('keeps both class and section when section is an arm or programme cohort', () => {
    const arm = resolveReportClassIdentity({
      studentGrade: 'JSS 2',
      sectionClass: 'JSS 2 Diamond',
    });
    expect(arm.classLabel).toBe('JSS 2');
    expect(arm.sectionLabel).toBe('JSS 2 Diamond');
    expect(arm.hasDistinctSection).toBe(true);
    expect(arm.combinedLabel).toBe('JSS 2 · JSS 2 Diamond');
  });

  it('infers school grade from section_class when student_grade is missing', () => {
    expect(inferGradeFromSection('Basic 5')).toBe('Basic 5');
    expect(inferGradeFromSection('JSS 3B — Robotics')).toBe('JSS 3');
    expect(inferGradeFromSection('SSS 1 Science')).toBe('SS 1');
    expect(inferGradeFromSection('Teen Developers Cohort')).toBeNull();

    const legacy = resolveReportClassIdentity({
      studentGrade: null,
      sectionClass: 'JSS 1',
    });
    expect(legacy.classLabel).toBe('JSS 1');
    expect(legacy.hasDistinctSection).toBe(false);
    expect(legacy.combinedLabel).toBe('JSS 1');
  });

  it('falls back cleanly for pure bootcamp cohorts with no school grade', () => {
    const cohort = resolveReportClassIdentity({
      studentGrade: '',
      sectionClass: 'Summer Python Bootcamp',
    });
    expect(cohort.classLabel).toBeNull();
    expect(cohort.sectionLabel).toBe('Summer Python Bootcamp');
    expect(cohort.hasDistinctSection).toBe(true);
    expect(cohort.combinedLabel).toBe('Summer Python Bootcamp');
  });
});
