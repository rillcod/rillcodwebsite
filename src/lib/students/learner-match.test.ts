import { describe, expect, it } from 'vitest';
import { maskPhone, rankLearners, sureLearner } from './learner-match';

const pool = [
  { id: 'a', full_name: 'Samuel Osahon Agha', parent_phone: '08031234567' },
  { id: 'b', full_name: 'Samuel Osahon Bello', parent_phone: '08030000001' },
  { id: 'c', full_name: 'Chinedu Okafor', parent_phone: null },
  { id: 'd', full_name: 'Precious Emuah', parent_phone: null },
  { id: 'e', full_name: 'Emuah Precious', parent_phone: null },
];

describe('learner matching', () => {
  it('links a full name in any order, but not when two learners share it', () => {
    expect(sureLearner('Okafor Chinedu', pool)?.id).toBe('c');
    expect(sureLearner('Precious Emuah', pool)).toBeNull();
    expect(rankLearners('Precious Emuah', pool)[0].reason).toContain('2 learners');
  });
  it('asks when the spelling differs or a name is missing', () => {
    expect(rankLearners('Chinedo Okafor', pool)[0]).toMatchObject({ learner: { id: 'c' }, level: 'likely' });
    expect(rankLearners('Samuel Agha', pool)[0]).toMatchObject({ learner: { id: 'a' }, level: 'likely' });
    expect(sureLearner('Samuel Agha', pool)).toBeNull();
  });
  it('accepts a shorter name when the parent phone proves it', () => {
    expect(sureLearner('Samuel Agha', pool, '+234 803 123 4567')?.id).toBe('a');
  });
  it('asks about the badly copied names that became second accounts', () => {
    for (const [typed, ours] of [
      ['Felicia Dortu Alengem -', 'Felicia Dortu Alemgen'],
      ['Kevin Omasuehe Adetabawen', 'Omasueno Adetebamen'],
      ['Oulwadamilare Bologunde', 'Damilare Dologunde Oluseyi'],
    ]) expect(rankLearners(typed, [{ id: 'x', full_name: ours }], { lookalikes: true })[0], typed).toMatchObject({ level: 'likely' });
  });
  it('does not ask about brothers and sisters', () => {
    expect(rankLearners('Adetebamen David', [{ id: 'x', full_name: 'Adetebamen Daniel' }], { lookalikes: true })).toEqual([]);
    expect(rankLearners('Blessing Dologunde', [{ id: 'x', full_name: 'Damilare Dologunde' }], { lookalikes: true })).toEqual([]);
  });
  it('never offers a learner with a different surname as the same person', () => {
    expect(rankLearners('Samuel Osahon Peters', pool)).toEqual([]);
  });
  it('never links a different name on phone alone', () => {
    expect(sureLearner('Grace Agha', pool, '08031234567')).toBeNull();
  });
  it('suggests while typing', () => {
    expect(rankLearners('chin', pool)[0]).toMatchObject({ learner: { id: 'c' }, level: 'maybe' });
  });
  it('hides most of a phone number', () => { expect(maskPhone('+2348031234567')).toBe('0803 *** 4567'); });
});
