import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/parents/links', () => ({ resolveOrCreateStudentRowId: async () => 'row' }));
import { saveLearnerDetails } from '@/lib/students/learner-details';
import { correctChildFromForm, syncParentContactAcrossStores } from './student-parent-identity';

let asked: any[] = [];
let t: Record<string, any[]>;
/** Enough of a database to read and change rows by id. */
const db: any = {
  auth: { admin: { updateUserById: async () => ({}) } },
  from: (name: string) => {
    const tests: Array<(r: any) => boolean> = [];
    let patch: any = null;
    const rows = () => t[name].filter((r) => tests.every((x) => x(r)));
    const q: any = {
      select: () => q, upsert: async (r: any) => { asked.push(r); return { error: null }; }, update: (p: any) => { patch = p; return q; },
      eq: (k: string, v: any) => { tests.push((r) => r[k] === v); return q; },
      in: (k: string, v: any[]) => { tests.push((r) => v.includes(r[k])); return q; },
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then: (ok: any) => { if (patch) rows().forEach((r) => Object.assign(r, patch)); return Promise.resolve({ data: rows(), error: null }).then(ok); },
    };
    return q;
  },
};
const form = (id: string, email: string, day: string, name: string, gender: string) => ({ id, email, submitted_at: `2026-10-${day}`, response_data: { parent_email: email, child_name: name, child_gender: gender } });
const joined = (lead_id: string) => ({ lead_id, child_index: 0, student_portal_user_id: 'kid', status: 'approved' });

beforeEach(() => {
  asked = [];
  t = {
    learner_change_requests: [],
    portal_users: [{ id: 'kid', full_name: 'Ada Obi', gender: 'female' }, { id: 'mum', full_name: 'Mrs Obi', email: 'mum@x.test', phone: null }],
    students: [{ id: 'row', full_name: 'Ada Obi', gender: 'female', age: 9, date_of_birth: '2017-01-01', parent_name: null, parent_email: 'first@x.test', parent_phone: null }],
    form_leads: [form('f1', 'mum@x.test', '01', 'Ada Obi', 'female'), form('f2', 'aunt@x.test', '05', 'Ada Obi', 'male')],
    form_lead_child_links: [joined('f1'), joined('f2')], parent_student_links: [{ parent_id: 'mum', student_id: 'row' }],
  };
});

describe('the first family to answer is believed', () => {
  it('does not let a second person change the name or gender', async () => {
    await correctChildFromForm(db, 'kid', t.form_leads[1].response_data, 0, 'f2');
    expect(t.students[0]).toMatchObject({ full_name: 'Ada Obi', gender: 'female' });
    expect(asked).toMatchObject([{ field: 'gender', old_value: 'female', new_value: 'male' }]);
  });
  it('fills a blank from any side, and turns a different answer into a request', async () => {
    t.students[0].gender = null; t.portal_users[0].gender = null; t.portal_users[0].role = 'student'; t.students[0].user_id = 'kid';
    const by = { id: 'mum', name: 'Mrs Obi', source: 'parent' };
    expect(await saveLearnerDetails(db, 'kid', { gender: 'female', date_of_birth: '2017-05-04' }, by)).toEqual({ saved: ['gender', 'date_of_birth'], asked: [] });
    expect(t.students[0]).toMatchObject({ gender: 'female', date_of_birth: '2017-05-04' });
    expect(await saveLearnerDetails(db, 'kid', { gender: 'male', full_name: 'ada obi' }, by)).toEqual({ saved: [], asked: ['gender'] });
    expect(t.students[0].gender).toBe('female');
  });
  it('lets a second person add a missing name', async () => {
    await correctChildFromForm(db, 'kid', { ...t.form_leads[1].response_data, child_name: 'Ada Grace Obi' }, 0, 'f2');
    expect(t.students[0]).toMatchObject({ full_name: 'Ada Grace Obi', gender: 'female' });
  });
  it('still lets the first form correct our record, in any order', async () => {
    t.students[0].gender = 'male';
    await correctChildFromForm(db, 'kid', t.form_leads[0].response_data, 0, 'f1');
    expect(t.students[0].gender).toBe('female');
  });
  it('lets the same parent correct their own answer', async () => {
    t.form_leads[1] = form('f2', 'mum@x.test', '05', 'Ada Obi', 'male');
    await correctChildFromForm(db, 'kid', t.form_leads[1].response_data, 0, 'f2');
    expect(t.students[0].gender).toBe('male');
  });
  it('a form never changes the email a parent signs in with', async () => {
    await syncParentContactAcrossStores(db, 'mum', { full_name: 'Ngozi', email: 'other@x.test', phone: '0803' }, 'fill-only');
    expect(t.portal_users[1]).toMatchObject({ full_name: 'Mrs Obi', email: 'mum@x.test', phone: '0803' });
    expect(t.students[0]).toMatchObject({ parent_name: 'Mrs Obi', parent_email: 'first@x.test', parent_phone: '0803' });
  });
});
