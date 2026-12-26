import { describe, expect, it } from 'vitest';
import { formParentOptions } from './form-parents';

const parents = [{ id: 'p', full_name: 'Mrs Sample', email: 'Mum@Mail.com' }];
const lead = (child: string) => ({ email: null, response_data: { child_name: child, parent_email: 'mum@mail.com' } });

describe('parents named on a consent form', () => {
  it('offers the parent for the child they named, names in any order', () => {
    expect(formParentOptions([{ id: 'a', full_name: 'Richard Oriakhi Osadebamwen' }, { id: 'b', full_name: 'Ada Bello' }], [lead('Oriakhi Richard')], parents))
      .toEqual(new Map([['a', [{ parentId: 'p', parentName: 'Mrs Sample', siblingName: '', formName: 'Oriakhi Richard' }]]]));
  });
  it('asks nothing for a shared surname, for two possible learners, or with no account', () => {
    expect(formParentOptions([{ id: 'a', full_name: 'Peter Oriakhi' }], [lead('Oriakhi Richard')], parents).size).toBe(0);
    expect(formParentOptions([{ id: 'a', full_name: 'Oriakhi Richard' }, { id: 'b', full_name: 'Richard Oriakhi James' }], [lead('Oriakhi Richard')], parents).size).toBe(0);
    expect(formParentOptions([{ id: 'a', full_name: 'Oriakhi Richard' }], [lead('Oriakhi Richard')], []).size).toBe(0);
  });
});
