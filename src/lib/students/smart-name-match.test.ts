import { describe, expect, it } from 'vitest';
import { matchesStudentQuery } from './smart-name-match';

describe('matchesStudentQuery', () => {
  const student = {
    full_name: 'Okafor, Chinedu Emmanuel',
    email: 'chinedu.okafor@school.edu',
    grade: 'JSS 1',
    current_class_name: 'JSS 1A',
  };

  it('matches reversed first and last names', () => {
    expect(matchesStudentQuery(student, 'Chinedu Okafor')).toBe(true);
    expect(matchesStudentQuery(student, 'Emmanuel Okafor')).toBe(true);
  });

  it('tolerates a 1-character typo on longer name tokens', () => {
    expect(matchesStudentQuery(student, 'Chinedo Okafor')).toBe(true);
    expect(matchesStudentQuery(student, 'Chiendu')).toBe(true);
  });

  it('rejects unrelated names', () => {
    expect(matchesStudentQuery(student, 'Bola Adeyemi')).toBe(false);
  });
});
