import { describe, expect, it } from 'vitest';
import { matchesStudentQuery, searchPeople } from './smart-name-match';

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

  it('keeps grades apart, however they are typed', () => {
    expect(matchesStudentQuery(student, 'jss1')).toBe(true);
    expect(matchesStudentQuery({ full_name: 'Bola Ade', grade: 'JSS 2' }, 'jss1')).toBe(false);
    expect(matchesStudentQuery(student, 'ss1')).toBe(false);
  });

  it('finds names with accents, and is not fooled by a single letter', () => {
    expect(matchesStudentQuery({ full_name: 'Ọlá Adéyẹmí' }, 'ola adeyemi')).toBe(true);
    expect(matchesStudentQuery({ full_name: 'Bola A' }, 'grace')).toBe(false);
  });

  it('puts the name that starts with the typed letters first', () => {
    const rows = [{ name: 'Grace Edet' }, { name: 'Musa Ed' }, { name: 'Edet Obi' }];
    expect(searchPeople(rows, 'ed').map((row) => row.name)).toEqual(['Edet Obi', 'Grace Edet', 'Musa Ed']);
  });
});
