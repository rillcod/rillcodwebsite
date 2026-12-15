import { describe, expect, it } from 'vitest';
import {
  classifyBillingSection,
  collectionGradeRank,
  compareReceiptNumbers,
  extractParentGrade,
  normalizeCollectionClass,
  smartTitleCaseName,
} from './class-grouping';

describe('billing class-grouping intelligence & sorting', () => {
  it('normalizes dotted, Roman-numeral, and armed class labels cleanly', () => {
    expect(normalizeCollectionClass('J.S.S. 2')).toBe('JSS 2');
    expect(normalizeCollectionClass('j.s. 1a')).toBe('JSS 1A');
    expect(normalizeCollectionClass('S.S.S. III')).toBe('SS 3');
    expect(normalizeCollectionClass('Basic IV')).toBe('Basic 4');
    expect(normalizeCollectionClass('pry. 5 - gold')).toBe('Primary 5 Gold');
    expect(normalizeCollectionClass('Pre-Nursery')).toBe('Pre-Nursery');
    expect(normalizeCollectionClass('nur. 2b')).toBe('Nursery 2B');
  });

  it('classifies Primary, Junior Secondary, and Senior Secondary accurately', () => {
    expect(classifyBillingSection('Basic 4 Gold')).toBe('primary');
    expect(classifyBillingSection('Pry. 6')).toBe('primary');
    expect(classifyBillingSection('J.S.S. 2')).toBe('junior_secondary');
    expect(classifyBillingSection('Year 8')).toBe('junior_secondary');
    expect(classifyBillingSection('S.S.S. 1')).toBe('senior_secondary');
    expect(classifyBillingSection('Grade 11')).toBe('senior_secondary');
  });

  it('ranks classes in Nigerian teaching order even with arms or Roman numerals', () => {
    const messy = ['S.S. 2', 'Basic IV Gold', 'J.S.S. 1A', 'Pre-Nursery', 'Basic 1', 'JSS II', 'Creche'];
    const sorted = [...messy].sort((a, b) => collectionGradeRank(a) - collectionGradeRank(b));
    expect(sorted).toEqual(['Creche', 'Pre-Nursery', 'Basic 1', 'Basic IV Gold', 'J.S.S. 1A', 'JSS II', 'S.S. 2']);
    expect(extractParentGrade('Basic 4 Gold')).toBe('Basic 4');
    expect(extractParentGrade('J.S.S. 2 - Diamond')).toBe('JSS 2');
  });

  it('title-cases ALL-CAPS and lowercase names while preserving mixed case', () => {
    expect(smartTitleCaseName('OKAFOR ADAEZE')).toBe('Okafor Adaeze');
    expect(smartTitleCaseName('john   doe')).toBe('John Doe');
    expect(smartTitleCaseName("O'Brien McDonald")).toBe("O'Brien McDonald");
  });

  it('sorts receipt numbers numerically and always puts blank receipts last', () => {
    const receipts = ['', 'WOF-10', 'WOF-2', '0029931', '0029930', '  '];
    const sorted = [...receipts].sort(compareReceiptNumbers);
    expect(sorted).toEqual(['0029930', '0029931', 'WOF-2', 'WOF-10', '', '  ']);
  });
});
