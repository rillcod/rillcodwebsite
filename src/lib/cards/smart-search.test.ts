import { describe, expect, it } from 'vitest';
import { matchesCardSearch, parseCardSearch } from './smart-search';

const ada = {
  name: 'Adaézè Okonkwo', email: 'ada2@school.com', code: 'RC-9F1B2C3D',
  schools: ['Key to Success'], classes: ['JSS 2', 'KTS · Robotics · JSS 2A'],
};
const find = (q: string) => matchesCardSearch(ada, parseCardSearch(q));

describe('Card Studio search', () => {
  it('needs every word, in any order and any field', () => {
    expect(find('okonkwo jss 2')).toBe(true);
    expect(find('success adaeze')).toBe(true);
    expect(find('okonkwo jss 3')).toBe(false);
  });
  it('treats a class and its number as one thing', () => {
    expect(find('jss2')).toBe(true);
    expect(find('JSS-2A')).toBe(true);
    expect(matchesCardSearch({ classes: ['Basic 10'] }, parseCardSearch('basic 1'))).toBe(false);
  });
  it('finds a code without matching random letters in it', () => {
    expect(find('rc-9f1b')).toBe(true);
    expect(find('9f1b2c3d')).toBe(true);
    expect(matchesCardSearch({ name: 'Bola', code: 'RC-ADA11111' }, parseCardSearch('ada'))).toBe(false);
  });
  it('turns status words into filters', () => {
    expect(parseCardSearch('jss 2 draft')).toEqual({ words: ['jss2'], card: null, report: 'draft' });
    expect(parseCardSearch('without a card')).toEqual({ words: [], card: 'unissued', report: null });
    expect(parseCardSearch('not issued published')).toEqual({ words: [], card: 'unissued', report: 'published' });
    expect(parseCardSearch('no result in basic 5')).toEqual({ words: ['basic5'], card: null, report: 'no_report' });
  });
  it('keeps a half-typed last word', () => {
    expect(parseCardSearch('and').words).toEqual(['and']);
    expect(parseCardSearch('ada and').words).toEqual(['ada', 'and']);
  });
  it('matches everyone when nothing is typed', () => expect(find('  ')).toBe(true));
});
