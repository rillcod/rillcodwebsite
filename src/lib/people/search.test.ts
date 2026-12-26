import { describe, expect, it } from 'vitest';
import { matchesPerson } from './search';

describe('finding a person', () => {
  const ada = ['Ada Ọsagie Obi', 'Regila School', '0803 123 4567', 'RC-ABCD1234', null];
  it('takes the words in any order, with or without marks', () => {
    expect(matchesPerson(ada, 'obi ada')).toBe(true);
    expect(matchesPerson(ada, 'osagie regila')).toBe(true);
    expect(matchesPerson(ada, 'obi bola')).toBe(false);
  });
  it('takes a phone or card code without spaces, and shows everyone for nothing typed', () => {
    expect(matchesPerson(ada, '08031234567')).toBe(true);
    expect(matchesPerson(ada, 'rcabcd1234')).toBe(true);
    expect(matchesPerson(ada, '  ')).toBe(true);
  });
});
