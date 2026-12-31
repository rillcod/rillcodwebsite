import { describe, expect, it } from 'vitest';
import { canWrite, findContacts, isLate, listCsv, NO_FILTERS, stepOf, storyWord, type CrmContact } from '@/lib/crm/contact-list';

const parent: CrmContact = { id: 'p', full_name: 'Testa Parent', role: 'parent', phone: '+2348030000001', school_name: 'Second School', pipeline_stage: 'won', family: [{ name: 'Testo Learner', school: null, className: null, left: false }] };
const lead: CrmContact = { id: 'l', full_name: 'Ann Enquiry', role: 'lead', email: 'ann@x.test', school_name: 'First School' };
const learner: CrmContact = { id: 's', full_name: 'Bea Learner', role: 'student', email: 'bea@rillcod.com', phone: '08030000002' };
const all = [parent, lead, learner];
const find = (over: object) => findContacts(all, { ...NO_FILTERS, ...over });

describe('the contacts list', () => {
  it('finds a parent by the name of the child, or by the number however it is typed', () => {
    expect(find({ search: 'testo' }).rows).toEqual([parent]);
    expect(find({ search: '0803 000 0001' }).rows).toEqual([parent]);
  });
  it('counts each step over what is shown, and a learner is never a new enquiry', () => {
    expect(find({ step: 'won' })).toMatchObject({ rows: [parent], steps: { won: 1, prospect: 1 }, total: 3 });
    expect(stepOf(learner)).toBeNull();
  });
  it('puts people without a school last when ordered by school', () => {
    expect(find({ order: 'school' }).rows.map((c) => c.id)).toEqual(['l', 'p', 's']);
  });
  it('writes only to people who can be reached and did not ask us to stop', () => {
    expect(canWrite(lead)).toBe(true);
    expect(canWrite({ ...lead, metadata: { quiet: true } })).toBe(false);
    expect(canWrite({ ...learner, phone: '' })).toBe(false);
  });
  it('saves what is on the screen, and a name cannot become a sum', () => {
    expect(listCsv([parent])).toContain('"Testo Learner","08030000001"');
    expect(listCsv([{ ...lead, full_name: '=1+1' }])).toContain(`"'=1+1"`);
  });
  it('uses plain words for history and lateness', () => {
    expect(storyWord('email_drip_2')).toBe('Automatic email');
    expect(isLate({ due_at: '2026-01-01', status: 'open' })).toBe(true);
    expect(isLate({ due_at: '2026-01-01', status: 'completed' })).toBe(false);
  });
});
