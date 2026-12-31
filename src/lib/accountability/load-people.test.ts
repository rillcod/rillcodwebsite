import { describe, expect, it } from 'vitest';
import { parentReach } from './load-people';
import { buildStudentExceptionQueues, PLACEHOLDER_EMAIL } from './student-exceptions';
import type { Person } from './types';

const record = (id: string, parent_phone: string | null, parent_email: string | null = null) => ({ id: `r-${id}`, user_id: id, parent_phone, parent_email });

describe('a parent we can reach', () => {
  it('needs a real number or address, not any words in the box', () => {
    const reach = parentReach([record('a', '0803 000 0000'), record('b', 'someone@mail.test'), record('c', 'none', 'child@rillcod.com'), record('d', null, 'mum@mail.test')], [], new Map());
    expect([...reach.phone]).toEqual(['a']);
    expect([...reach.email]).toEqual(['d']);
  });
  it('counts a parent account joined to the learner', () => {
    const reach = parentReach([record('a', null)], [{ student_id: 'r-a', parent_id: 'p' }], new Map([['p', { phone: '+2348030000000', email: 'dad@mail.test' }]]));
    expect(reach.phone.has('a') && reach.email.has('a')).toBe(true);
  });
});

describe('accounts called not real', () => {
  it('never mistakes a name for a test account', () => {
    for (const real of ['testimony748@rillcod.com', 'attest.obi@mail.com', 'samplet@mail.com']) expect(PLACEHOLDER_EMAIL.test(real)).toBe(false);
    for (const junk of ['test@mail.com', 'test12@mail.com', 'my.test@mail.com', 'a@example.com', 'no-reply@mail.com']) expect(PLACEHOLDER_EMAIL.test(junk)).toBe(true);
  });
  it('never offers to delete a learner with an old result', () => {
    const base = { id: 'a', full_name: '', email: '', role: 'student', is_active: true, enrollment_type: null, school_name: null, class_from_roster: null, class_on_profile: null, roster_status: null, class_id: null, group: 'here', reports_published: 0, reports_draft: 0, has_parent_contact: false, flags: ['no_class'] } as unknown as Person;
    expect(buildStudentExceptionQueues([{ ...base, reports_total: 0 }]).all[0].purge_eligible).toBe(true);
    expect(buildStudentExceptionQueues([{ ...base, reports_total: 1 }]).all[0].purge_eligible).toBe(false);
  });
});
