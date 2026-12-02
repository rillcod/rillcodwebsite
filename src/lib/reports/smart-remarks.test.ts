import { describe, expect, it } from 'vitest';
import { buildSmartStudentRemarks } from './smart-remarks';

describe('buildSmartStudentRemarks', () => {
  it('references only the recorded assessment basis for exam-only records', () => {
    const out = buildSmartStudentRemarks({
      studentName: 'Adaeze Okafor',
      courseName: 'Python Programming',
      currentModule: 'Functions & Loops',
      nextModule: 'Data Structures',
      overallScore: 88,
      recordedLabels: ['Examination'],
    });
    expect(out.keyStrengths).toContain('Adaeze');
    expect(out.keyStrengths).toContain('88%');
    expect(out.keyStrengths).toContain('Examination');
    expect(out.keyStrengths).not.toMatch(/homework|attendance|practical/i);
    expect(out.areasForGrowth).toContain('Data Structures');
  });

  it('adapts tone honestly for developing and lower score bands', () => {
    const mid = buildSmartStudentRemarks({
      studentName: 'Tunde Bello',
      courseName: 'Robotics',
      overallScore: 62,
      recordedLabels: ['First Test', 'Examination'],
    });
    expect(mid.keyStrengths).toContain('First Test and Examination');
    expect(mid.keyStrengths).toContain('62%');

    const low = buildSmartStudentRemarks({
      studentName: 'Chidi Eze',
      courseName: 'Scratch Coding',
      overallScore: 34,
      recordedLabels: ['First Test'],
    });
    expect(low.keyStrengths).toContain('34%');
    expect(low.areasForGrowth).toMatch(/foundational|fundamentals|core/i);
  });
});
