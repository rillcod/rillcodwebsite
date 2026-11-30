import { describe, expect, it } from 'vitest';
import {
  compactClassDisplayName,
  shuffleCopyItems,
  smartRenameExamTitle,
} from './copy-helpers';

describe('smart exam copy helpers', () => {
  it('extracts compact class label from compound school-programme-class names', () => {
    expect(compactClassDisplayName('Word of Faith · Teen Dev · JSS 2A')).toBe('JSS 2A');
    expect(compactClassDisplayName('Basic 5')).toBe('Basic 5');
  });

  it('replaces source class name inside exam title cleanly', () => {
    expect(
      smartRenameExamTitle('Basic 4 Mid-Term Coding Exam', 'Basic 4', 'Basic 5'),
    ).toBe('Basic 5 Mid-Term Coding Exam');

    expect(
      smartRenameExamTitle(
        'JSS 1A Python Assessment',
        'Word of Faith · Teen Dev · JSS 1A',
        'Word of Faith · Teen Dev · JSS 1B',
      ),
    ).toBe('JSS 1B Python Assessment');
  });

  it('appends target class when title has no class token', () => {
    expect(
      smartRenameExamTitle('Mid-Term Robotics Exam', null, 'JSS 2B'),
    ).toBe('Mid-Term Robotics Exam — JSS 2B');
  });

  it('respects custom title while avoiding duplicate class suffixes', () => {
    expect(
      smartRenameExamTitle('Old Title', 'Basic 4', 'Basic 5', 'First Term Coding Exam'),
    ).toBe('First Term Coding Exam — Basic 5');

    expect(
      smartRenameExamTitle('Old Title', 'Basic 4', 'Basic 5', 'Basic 5 First Term Coding'),
    ).toBe('Basic 5 First Term Coding');
  });

  it('shuffles without mutating source array or losing elements', () => {
    const src = [1, 2, 3, 4, 5, 6];
    const out = shuffleCopyItems(src);
    expect(src).toEqual([1, 2, 3, 4, 5, 6]);
    expect(out).toHaveLength(6);
    expect([...out].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
