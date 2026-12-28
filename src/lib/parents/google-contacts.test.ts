import { describe, expect, it } from 'vitest';
import { planGoogle, type GooglePerson } from './google-contacts';

const now = Date.parse('2027-01-10T06:00:00Z'), old = '2027-01-01T06:00:00Z';
const ada = { phone: '2348031110001', name: 'REG Basic4 Ada Bello (Mrs Bello)' };
const person = (id: string, name: string, phone: string): GooglePerson => ({ resourceName: `people/${id}`, names: [{ displayName: name }], phoneNumbers: [{ value: phone }] });
const link = (name = ada.name, made_at = old) => ({ phone: ada.phone, resource_name: 'people/c1', name, made_at });
const plan = (people: GooglePerson[], links = [] as ReturnType<typeof link>[], saved = new Map<string, string>()) => planGoogle([ada], people, links, saved, now);

describe('parents in Google Contacts', () => {
  it('adds a parent who is not there', () => expect(plan([]).create).toEqual([ada]));
  it('never adds a number twice, however it is written', () => {
    for (const written of ['0803 111 0001', '+234 803 111 0001', '2348031110001']) expect(plan([person('x', 'Mama Ada', written)])).toMatchObject({ create: [], rename: [], left: 1 });
  });
  it('changes a name we gave when the child moves up', () => {
    expect(plan([person('c1', 'REG Basic3 Ada Bello', '08031110001')], [link('REG Basic3 Ada Bello')]).rename).toMatchObject([{ name: ada.name, person: { resourceName: 'people/c1' } }]);
  });
  it('leaves a name somebody changed by hand', () => expect(plan([person('c1', 'Mama Ada, call after 4', '08031110001')], [link()])).toMatchObject({ create: [], rename: [], left: 1 }));
  it('does not bring back a contact somebody deleted', () => expect(plan([], [link()])).toMatchObject({ create: [], left: 1 }));
  it('waits when a contact was only just made', () => expect(plan([], [link(ada.name, '2027-01-10T05:59:00Z')])).toEqual({ create: [], rename: [], adopt: [], left: 0 }));
  it('takes over what a stopped run or the phone file already made', () => {
    expect(plan([person('c9', ada.name, '08031110001')]).adopt).toMatchObject([{ resourceName: 'people/c9' }]);
    expect(plan([person('c9', 'REG Basic3 Ada Bello', '08031110001')], [], new Map([[ada.phone, 'REG Basic3 Ada Bello']])).rename).toHaveLength(1);
  });
  it('does nothing when all is well', () => expect(plan([person('c1', ada.name, '08031110001')], [link()])).toEqual({ create: [], rename: [], adopt: [], left: 0 }));
});
