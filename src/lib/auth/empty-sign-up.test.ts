import { isEmptySignUp } from './empty-sign-up';

const empty = { role: 'student', is_active: false, school_id: null, class_id: null, email: 'someone@gmail.com' };

describe('isEmptySignUp', () => {
  it('sees a record nobody ever placed', () => {
    expect(isEmptySignUp(empty)).toBe(true);
  });

  it('never mistakes a real person for an empty record', () => {
    expect(isEmptySignUp({ ...empty, is_active: true })).toBe(false);
    expect(isEmptySignUp({ ...empty, school_id: 's1' })).toBe(false);
    expect(isEmptySignUp({ ...empty, class_id: 'c1' })).toBe(false);
    expect(isEmptySignUp({ ...empty, email: 'ada@rillcod.com' })).toBe(false);
    expect(isEmptySignUp({ ...empty, role: 'parent' })).toBe(false);
    expect(isEmptySignUp({ ...empty, role: 'teacher' })).toBe(false);
    expect(isEmptySignUp(null)).toBe(false);
  });
});
