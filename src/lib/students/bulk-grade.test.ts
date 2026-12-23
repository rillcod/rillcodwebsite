import { describe, expect, it } from 'vitest';
import { fixedBand } from '@/lib/classes/naming';
import { gradeLast, isBulkGradeHeader, parseBulkGrade, readGradeHeading, stripBulkGrade } from './bulk-grade';

describe('bulk registration grade parsing', () => {
  it.each([
    ['KG2B', { grade: 'Nursery 2', arm: 'B' }],
    ['Nursery 3', { grade: 'Nursery 3', arm: null }],
    ['PRIMARY 4A', { grade: 'Basic 4', arm: 'A' }],
    ['JSS2C', { grade: 'JSS 2', arm: 'C' }],
    ['SSS 1', { grade: 'SS 1', arm: null }],
  ])('normalizes %s into canonical grade and separate arm', (input, expected) => {
    expect(parseBulkGrade(input)).toEqual(expected);
  });

  it('recognizes a grade-only header and strips inline grade text from a name', () => {
    expect(isBulkGradeHeader('KG 1A:')).toBe(true);
    expect(stripBulkGrade('Ada Okafor KG 1A')).toBe('Ada Okafor');
  });

  it.each([
    ['JSS2', 'JSS 2', null], ['JSS 2 STUDENTS', 'JSS 2', null], ['J.S.S 2', 'JSS 2', null], ['JSS TWO:', 'JSS 2', null],
    ['JSS II', 'JSS 2', null], ['Class: JSS 2C', 'JSS 2', 'C'], ['JSS 2 (15)', 'JSS 2', null], ['*JSS 3 A*', 'JSS 3', 'A'],
    ['Primary Four names', 'Basic 4', null], ['Junior Secondary 1', 'JSS 1', null], ['SSS 1 - B', 'SS 1', 'B'], ['S.S.S 3', 'SS 3', null],
    ['JSS 2 Gold', 'JSS 2', null], ['JSS 1-3', null, null], ['JSS 1 & 2', null, null],
  ])('reads %s as a class heading, not a learner', (line, grade, arm) => {
    expect(readGradeHeading(line)).toEqual({ grade, arm, names: '' });
  });

  it('reads arms under a class, and names on the heading line', () => {
    expect(readGradeHeading('C', 'JSS 2')).toEqual({ grade: 'JSS 2', arm: 'C', names: '' });
    expect(readGradeHeading('3B', 'JSS 2')).toEqual({ grade: 'JSS 3', arm: 'B', names: '' });
    expect(readGradeHeading('C')).toBeNull();
    expect(readGradeHeading('JSS 2: Ada Obi, Sam Agha')).toEqual({ grade: 'JSS 2', arm: null, names: 'Ada Obi, Sam Agha' });
  });

  it('never mistakes a learner for a heading', () => {
    for (const name of ['Ada Obi', 'Isaac Ibe', 'Jessica Two', 'Grace One', 'Ada Obi JSS 2', 'JSS 2 Ada Obi', 'SS Ibrahim']) expect(readGradeHeading(name, 'JSS 1')).toBeNull();
    expect(gradeLast('JSS 2C Ada Obi')).toBe('Ada Obi - JSS 2C');
    expect(gradeLast('Ada Obi - JSS 2')).toBe('Ada Obi - JSS 2');
  });

  it('uses the canonical Nursery 1-3 fixed band', () => {
    expect(fixedBand('Nursery 3')).toEqual({
      lvl: 'Nursery',
      low: 1,
      high: 3,
      label: 'Nursery 1-3',
    });
  });
});

