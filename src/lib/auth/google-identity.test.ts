import { googleDisplayName } from './google-identity';

describe('googleDisplayName', () => {
  it('reads the name Google gives, tidied', () => {
    expect(googleDisplayName({ user_metadata: { full_name: ' Ada Parent ' } })).toBe('Ada Parent');
    expect(googleDisplayName({ user_metadata: { name: 'Ada' } })).toBe('Ada');
  });

  it('never makes one up', () => {
    expect(googleDisplayName({ user_metadata: { full_name: '  ' } })).toBeNull();
    expect(googleDisplayName({ user_metadata: null })).toBeNull();
  });
});
