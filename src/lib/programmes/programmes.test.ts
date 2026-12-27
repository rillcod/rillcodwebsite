import { describe, expect, it } from 'vitest';
import { joinsBeside } from './join';
import { childOfFamily, tagLearner, taggedLearner } from './own-learner';
import { extraPlaces, learnerClassIds, learnerInClass } from './places';

const today = '2027-01-08';
const home = (over: object = {}) => ({ type: 'school', status: 'active', register: 'active', ends: null, ...over }) as any;

describe('joining a programme', () => {
  it('keeps the school class', () => {
    expect(joinsBeside(home(), 'special', today)).toBe(true);
    expect(joinsBeside(home(), 'online', today)).toBe(true);
    // Older classes carry no kind, and they are school classes.
    expect(joinsBeside(home({ type: null, register: null }), 'special', today)).toBe(true);
  });
  it('never puts one school class beside another', () => {
    expect(joinsBeside(home(), 'school', today)).toBe(false);
    expect(joinsBeside(home(), null, today)).toBe(false);
  });
  it('becomes the home when there is nothing to keep', () => {
    expect(joinsBeside(null, 'special', today)).toBe(false);
    expect(joinsBeside(home({ register: 'withdrawn' }), 'special', today)).toBe(false);
    expect(joinsBeside(home({ status: 'completed' }), 'special', today)).toBe(false);
  });
  it('replaces a programme that is over, not one still running', () => {
    expect(joinsBeside(home({ type: 'special', ends: '2026-09-04' }), 'special', today)).toBe(false);
    expect(joinsBeside(home({ type: 'special', ends: '2027-02-01' }), 'special', today)).toBe(true);
    expect(joinsBeside(home({ type: 'special' }), 'online', today)).toBe(false);
  });
});

describe('knowing our own learner', () => {
  const family = [{ id: 'a', full_name: 'Chidera Okafor' }, { id: 'b', full_name: 'Chidere Okafor' }, { id: 'c', full_name: 'Emeka Okafor' }];
  it('finds the child in the family, in any word order', () => {
    expect(childOfFamily('Okafor Emeka', family)?.id).toBe('c');
    expect(childOfFamily('Emeka Daniel Okafor', family)?.id).toBe('c');
    expect(childOfFamily('Chidera Okafor', family)?.id).toBe('a');
  });
  it('does not guess between twins or take a brother', () => {
    expect(childOfFamily('Chiderah Okafor', family)).toBeNull();
    expect(childOfFamily('Ngozi Okafor', family)).toBeNull();
  });
  it('remembers who the child is on the registration', () => {
    const id = '3f0c8a52-1111-4222-8333-444455556666';
    const notes = tagLearner('[SpecialPage: x]', id);
    expect(taggedLearner(notes)).toBe(id);
    expect(tagLearner(notes, 'other')).toBe(notes);
  });
});

describe('where a learner learns', () => {
  const db = (rows: any[], error: any = null) => {
    const chain: any = { select: () => chain, eq: () => chain, in: () => chain, then: (ok: any) => Promise.resolve({ data: rows, error }).then(ok) };
    return { from: () => chain };
  };
  const row = { class_id: 'film', classes: { id: 'film', name: 'AI Film', status: 'active', school_id: 'online', schools: { name: 'Online School' }, academic_offerings: { enrollment_type: 'special' } } };
  it('lists home first and the programme beside it, once', async () => {
    expect(await learnerClassIds(db([row, row]), { id: 'x', class_id: 'home' })).toEqual(['home', 'film']);
    expect(await extraPlaces(db([row]), 'x', 'film')).toEqual([]);
  });
  it('still shows the home class when the register cannot be read', async () => {
    expect(await learnerInClass(db([], { message: 'down' }), { id: 'x', class_id: 'home' }, 'home')).toBe(true);
    expect(await learnerInClass(db([], { message: 'down' }), { id: 'x', class_id: 'home' }, 'film')).toBe(false);
  });
});
