import { describe, expect, it } from 'vitest';
import { trueParentContacts } from './true-contact';

const linked = { id: 'p1', full_name: 'Precious', email: 'Precious@Mail.com', phone: '08030000001' };
const onFile = { parent_name: 'Old', parent_email: 'old@mail.com', parent_phone: '08099999999' };

describe('trueParentContacts', () => {
  it('sends only to the confirmed parent once there is one', () => {
    expect(trueParentContacts([linked], onFile)).toEqual([{ userId: 'p1', name: 'Precious', email: 'precious@mail.com', phone: '08030000001' }]);
  });
  it('uses the record while nobody has confirmed, or when the account has no contact', () => {
    expect(trueParentContacts([], onFile)[0]).toMatchObject({ userId: null, email: 'old@mail.com' });
    expect(trueParentContacts([{ ...linked, email: null, phone: ' ' }], onFile)[0]).toMatchObject({ phone: '08099999999' });
  });
  it('has no destination when there is nothing', () => expect(trueParentContacts([], null)).toEqual([]));
});
