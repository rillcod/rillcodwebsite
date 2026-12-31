import { describe, expect, it } from 'vitest';
import { plainSearch, schoolsOfForm, schoolTheyMeant } from './typed-school';

const gra = { id: 'gra' }, ugbor = { id: 'ugbor' };

describe('the school a parent typed', () => {
  it('means the form’s own school when two campuses share the name', () => {
    expect(schoolTheyMeant('gra', [ugbor, gra])).toBe(gra);
    expect(schoolTheyMeant('ugbor', [ugbor, gra])).toBe(ugbor);
  });
  it('means another school only when the words fit that one alone', () => {
    expect(schoolTheyMeant('ugbor', [gra])).toBe(gra);
    expect(schoolTheyMeant('elsewhere', [ugbor, gra])).toBeNull();
    expect(schoolTheyMeant(null, [])).toBeNull();
  });
  it('searches for what was typed, not for everything', () => expect(plainSearch(' 100%_a ')).toBe('100\\%\\_a'));
  it('looks for the child in both schools, the form’s first', () => {
    expect(schoolsOfForm({ school_id: 'ugbor', matched_school_id: 'gra' })).toEqual(['ugbor', 'gra']);
    expect(schoolsOfForm({ school_id: 'gra', matched_school_id: 'gra' })).toEqual(['gra']);
  });
});
