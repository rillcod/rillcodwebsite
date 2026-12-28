import { describe, expect, it } from 'vitest';
import { whoTakes } from './who-takes';

const t = (id: string, schools: string[], is_active = true) => ({ id, is_active, school_id: null, places: schools.map((school_id) => ({ school_id })) });
const room = (id: string, school_id: string, teacher_id: string) => ({ id, school_id, teacher_id });

describe('who takes a class when its teacher leaves', () => {
  const rooms = [room('1', 'a', 'amaka'), room('2', 'a', 'ben'), room('3', 'b', 'chi')];
  it('takes a teacher of the same school with the fewest classes there', () => {
    expect(whoTakes(rooms[0], 'amaka', [t('amaka', ['a']), t('ben', ['a']), t('chi', ['a', 'b'])], rooms)).toBe('chi');
  });
  it('never takes somebody switched off or from another school', () => {
    expect(whoTakes(rooms[0], 'amaka', [t('amaka', ['a']), t('ben', ['a'], false), t('chi', ['b'])], rooms)).toBeNull();
  });
});
