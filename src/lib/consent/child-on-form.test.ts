import { describe, expect, it } from 'vitest';
import { parentSpelling, childOnForm, childToday, correctedName, gradeOnForm, gradesAgree, isBehind, sameChild, slotsForChildren } from './child-on-form';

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

describe('a form from an earlier school year', () => {
  const now = new Date('2026-12-27T09:00:00Z'), july = '2026-06-10T09:00:00Z', october = '2026-10-10T09:00:00Z';
  it('reads the class the way parents write it', () => {
    expect(gradeOnForm('Year 3', 7)).toBe('Basic 3');
    expect(gradeOnForm('4', 9)).toBe('Basic 4');
    expect(gradeOnForm('JSS 2', 12)).toBe('JSS 2');
  });
  it('moves the child up one class for each new school year', () => {
    expect(childToday({ className: 'Basic 3', age: '8' }, july, now)).toMatchObject({ gradeThen: 'Basic 3', grade: 'Basic 4', sessions: 1 });
    expect(childToday({ className: 'Basic 3', age: '8' }, october, now)).toMatchObject({ grade: 'Basic 3', age: 8, sessions: 0 });
    expect(childToday({ className: 'Basic 3', age: '8' }, '2025-11-01T09:00:00Z', now)).toMatchObject({ age: 9 });
    expect(childToday({ className: 'SS 3', age: '17' }, july, now).grade).toBeNull();
  });
  it('takes a class staff corrected as the class now', () => {
    const form = { children: [{ name: 'Ada Obi', class: 'Basic 4', age: '9', corrected_on: '2026-12-20T09:00:00Z' }] };
    expect(childToday(childOnForm(form, 0), july, now)).toMatchObject({ grade: 'Basic 4', age: 9, sessions: 0 });
  });
  it('accepts our record at the class then or now, and says when it is behind', () => {
    const form = childToday({ className: 'Basic 3', age: '8' }, july, now);
    expect([gradesAgree(form, 'Basic 3'), gradesAgree(form, 'Basic 4'), gradesAgree(form, 'Basic 5'), gradesAgree(form, 'Basic 2')]).toEqual([true, true, false, false]);
    expect([isBehind(form, 'Basic 3'), isBehind(form, 'Basic 4'), isBehind(form, null)]).toEqual([true, false, false]);
  });
});

it('takes the parent’s spelling and keeps the names they left out', () => {
  expect(parentSpelling('Duke Delison', 'Duke Deuson Eloghosa')).toBe('Duke Delison Eloghosa');
  expect(parentSpelling('Ada Obi', 'Obi Ada')).toBeNull();
  expect(parentSpelling('Ike Obi', 'Ada Obi')).toBeNull();
});
