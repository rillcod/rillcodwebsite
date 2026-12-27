import { describe, expect, it } from 'vitest';
import { childOnForm, correctedName, sameChild, slotsForChildren } from './child-on-form';

describe('what a consent form says about a child', () => {
  it('gives the single-child answers to the first child only', () => {
    const form = { child_name: 'Ada Obi', child_gender: 'female', children: [{ name: 'Ada Obi' }, { name: 'Ike Obi' }] };
    expect(childOnForm(form, 0)).toMatchObject({ name: 'Ada Obi', gender: 'female' });
    expect(childOnForm(form, 1)).toMatchObject({ name: 'Ike Obi', gender: '' });
  });
  it('corrects the spelling and adds a missing name, but never makes a name shorter', () => {
    expect(correctedName('Ada Chioma Obi', 'Ada Obi')).toBe('Ada Chioma Obi');
    expect(correctedName('Ada Obi', 'Ada Chioma Obi')).toBeNull();
    expect(correctedName('Obi Ada', 'Ada Obi')).toBeNull();
  });
  it('never renames a brother or sister', () => {
    expect(sameChild('Ike Obi', 'Ada Obi')).toBe(false);
    expect(correctedName('Ikenna Paul Obi', 'Ada Obi')).toBeNull();
  });
  it('puts each line on its own child and leaves an unclear line out', () => {
    const kids = [{ id: 'a', full_name: 'Ada Obi' }, { id: 'i', full_name: 'Ikenna Obi' }];
    expect([...slotsForChildren(['Ikenna Obi', 'Ada Obi', 'Someone Else'], kids)]).toEqual([[0, 'i'], [1, 'a']]);
  });
});
