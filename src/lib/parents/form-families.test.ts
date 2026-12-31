import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/sync/student-parent-identity', () => ({ correctChildFromForm: vi.fn(), syncStudentIdentityAcrossStores: vi.fn() }));
vi.mock('@/lib/parents/links', () => ({ isParentLinkConflict: () => false, syncExplicitParentStudentLink: vi.fn() }));
vi.mock('@/lib/consent/lead-child-links', () => ({ upsertLeadChildLink: vi.fn() }));
vi.mock('@/lib/audit/log', () => ({ logAudit: vi.fn() }));
import { formFamilies, linesToClose, straightenLines, type Lead, type Learner, type Parent } from './form-families';

const mum: Parent = { id: 'mum', full_name: 'Mrs Obi', email: 'mum@x.test', phone: null };
const ada: Learner = { id: 'ada', rowId: 'r-ada', full_name: 'Adaeze Chioma Obi', school_id: 's', parent_phone: null, parent_email: null };
const form = (over: Partial<Lead> = {}, data = {}): Lead => ({ id: 'f', email: 'mum@x.test', school_id: 's', matched_school_id: null, matched_parent_id: null, response_data: { child_name: 'Adaeze Chioma Obi', ...data }, ...over });
const find = (leads: Lead[], learner = ada, parents = [mum], heldBy = new Map<string, string>()) => formFamilies({ leads, learners: [learner], parents, heldBy });

describe('joining a parent to the child on their form', () => {
  it('joins on its own only with a second proof', () => {
    expect(find([form()])).toMatchObject([{ sure: false }]);
    expect(find([form({ matched_parent_id: 'mum' })])).toMatchObject([{ sure: true }]);
    expect(find([form()], { ...ada, parent_phone: '+2348031234567' }, [{ ...mum, phone: '0803 123 4567' }])).toMatchObject([{ sure: true }]);
    // Anybody can type a number on an open form.
    expect(find([form({}, { parent_whatsapp: '0803 123 4567' })], { ...ada, parent_phone: '+2348031234567' })).toMatchObject([{ sure: false }]);
  });
  it('asks when we hold another contact for the child, or two parents name them', () => {
    expect(find([form({ matched_parent_id: 'mum' })], { ...ada, parent_phone: '08099999999' })).toMatchObject([{ sure: false }]);
    const dad = { ...mum, id: 'dad', email: 'dad@x.test' };
    const both = find([form({ matched_parent_id: 'mum' }), form({ id: 'g', email: 'dad@x.test', matched_parent_id: 'dad' })], ada, [mum, dad]);
    expect(both.map((f) => [f.sure, f.why])).toEqual([[false, 'Two parents named this child.'], [false, 'Two parents named this child.']]);
  });
  it('leaves a child who already has a parent, or is in another school', () => {
    expect(find([form()], ada, [mum], new Map([['r-ada', 'other']]))).toEqual([]);
    expect(find([form({ school_id: 'elsewhere' })])).toEqual([]);
    // Read as the wrong campus, the child is still found on the form's own school, and the other way round.
    expect(find([form({ matched_school_id: 'elsewhere' })])).toHaveLength(1);
    expect(find([form({ school_id: 'elsewhere', matched_school_id: 's' })])).toHaveLength(1);
  });
});

it('puts brothers back on their own lines', () => {
  const line = (id: string, child: number, who: string) => ({ id, lead_id: 'f', child_index: child, student_portal_user_id: who, status: 'approved', source: 'x', linked_by: null, metadata: null });
  const names = new Map([['a', 'Ada Obi'], ['i', 'Ikenna Obi']]);
  expect(straightenLines(['Ada Obi', 'Ikenna Obi'], [line('1', 0, 'i'), line('2', 1, 'a')], names).map((l) => [l.student_portal_user_id, l.child_index])).toEqual([['i', 1], ['a', 0]]);
  expect(straightenLines(['Ada Obi', 'Ikenna Obi'], [line('1', 0, 'a'), line('2', 1, 'i')], names)).toEqual([]);
});

it('does not trust an account the system joined by itself, so one form cannot collect other children', () => {
  const lead = form({ matched_parent_id: 'mum' });
  const world = { leads: [lead], learners: [ada], parents: [mum], heldBy: new Map<string, string>() };
  expect(formFamilies(world)[0].sure).toBe(true);
  expect(formFamilies({ ...world, joinedAlone: new Set(['f']) })[0].sure).toBe(false);
  expect(formFamilies({ ...world, refused: new Set(['f:ada']) })).toEqual([]);
});

it('closes a line only when the same parent already has the child', () => {
  const world = { leads: [form()], learners: [ada], parents: [mum], closed: new Set<string>() };
  expect(linesToClose({ ...world, heldBy: new Map([['r-ada', 'mum']]) })).toMatchObject([{ leadId: 'f', childIndex: 0, learnerId: 'ada', parentId: 'mum' }]);
  expect(linesToClose({ ...world, heldBy: new Map([['r-ada', 'other']]) })).toEqual([]);
  expect(linesToClose({ ...world, heldBy: new Map([['r-ada', 'mum']]), closed: new Set(['f:0']) })).toEqual([]);
});

describe('a name we copied badly from paper', () => {
  const duke: Learner = { ...ada, full_name: 'Duke Deuson Eloghosa', grade: 'Basic 4', gender: 'male' };
  const sent = { submitted_at: new Date().toISOString(), matched_parent_id: 'mum' };
  const said = { child_name: 'Duke Delison', child_class: 'Basic 4', child_gender: 'male' };
  it('joins when two names and the class fit and nobody else does', () => expect(find([form(sent, said)], duke)).toMatchObject([{ sure: true, misspelt: true }]));
  it('asks when the class or gender is different, or staff did not make the account', () => {
    expect(find([form(sent, { ...said, child_class: 'Basic 1' })], duke).some((f) => f.sure)).toBe(false);
    expect(find([form(sent, { ...said, child_gender: 'female' })], duke).some((f) => f.sure)).toBe(false);
    expect(find([form({ ...sent, matched_parent_id: null }, said)], duke).some((f) => f.sure)).toBe(false);
  });
  it('never takes a brother or sister with the same double surname', () => {
    const zora = { ...duke, full_name: 'Kevwe-Madago Zora', gender: null };
    expect(find([form(sent, { child_name: 'Kevwe-madago Amarachi Kendra', child_class: 'Basic 4' })], zora).some((f) => f.sure)).toBe(false);
  });
});

it('asks when a badly spelt name is only a guess and somebody else is in the right class', () => {
  const last = new Date(); last.setFullYear(last.getFullYear() - 1);
  const lead = form({ submitted_at: last.toISOString(), matched_parent_id: 'mum' }, { child_name: 'Damilare Theresa Dologunde', child_class: 'Basic 2' });
  const behind: Learner = { ...ada, id: 'one', rowId: 'r1', full_name: 'Damilare Dologunde Oluseyi', grade: 'Basic 2' };
  const right: Learner = { ...ada, id: 'two', rowId: 'r2', full_name: 'Oulwadamilare Bologunde', grade: 'Basic 3' };
  const world = (learners: Learner[], heldBy = new Map<string, string>()) => formFamilies({ leads: [lead], learners, parents: [mum], heldBy })[0];
  expect(world([behind]).sure).toBe(true);
  expect(world([behind, right])).toMatchObject({ sure: false, rival: { id: 'two' }, why: 'Another learner fits the class better.' });
  expect(world([behind, right], new Map([['r2', 'other']])).sure).toBe(true);
});
