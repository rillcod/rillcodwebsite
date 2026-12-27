import { selfMadeRole } from './role-utils';

describe('selfMadeRole', () => {
  it('lets a sign-up ask for a learner or parent account only', () => {
    expect(selfMadeRole({ user_metadata: { role: 'student' } })).toBe('student');
    expect(selfMadeRole({ user_metadata: { role: 'parent' } })).toBe('parent');
    expect(selfMadeRole({ user_metadata: {} })).toBe('student');
  });

  it('never makes staff from what a visitor typed', () => {
    for (const role of ['admin', 'teacher', 'school', 'anything', 123]) {
      expect(selfMadeRole({ user_metadata: { role } })).toBeNull();
    }
  });

  it('never makes a person from a Google sign-in', () => {
    expect(selfMadeRole({ app_metadata: { provider: 'google' }, user_metadata: { role: 'student' } })).toBeNull();
  });
});
