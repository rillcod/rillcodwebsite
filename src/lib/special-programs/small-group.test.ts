import { describe, expect, it } from 'vitest';
import { atPrice, classTimes, groupPrice, placesLeft, placesWords, startElsewhere, restDueOn, sayDue, type SmallGroup } from './small-group';
import { isFamily, leftIn, placesTaken, waitingFor } from './places';
import { classifyRegistrationDuplicate, resolveProgramTuitionContext } from '@/lib/summer-school/registration-intake';

const group: SmallGroup = { places: 8, online_only: true, days: 'Saturdays', start_time: '16:00', hours: 2, family_fee: 45_000, early_fee: 45_000, early_until: '2027-01-16', abroad: { uk: { times: 2.5, rate: 1_762 }, abroad: { times: 3.25, rate: 1_389 } } };
const page = { id: '11111111-1111-4111-8111-111111111111', online_fee: 50_000, onsite_fee: 0, deposit_percent: 50, content: { group } };

describe('what a family pays', () => {
  const on = (today: string, more = {}) => groupPrice(page, { mode: 'Online', today, ...more });
  it('uses the early price up to its last day, then the usual one', () => {
    expect(on('2027-01-16')).toEqual({ fee: 45_000, usual: 50_000, reason: 'early' });
    expect(on('2027-01-17').fee).toBe(50_000);
  });
  it('never adds two discounts together', () => expect(on('2027-01-10', { family: true }).fee).toBe(45_000));
  it('gives the family price after the early day', () => expect(on('2027-02-01', { family: true })).toMatchObject({ fee: 45_000, reason: 'family' }));
  it('charges the abroad price whatever else is true', () => expect(on('2027-01-10', { place: 'abroad', family: true }).fee).toBe(162_500));
  it('leaves a programme without group settings as it was', () => {
    expect(groupPrice({ online_fee: 50_000, onsite_fee: 40_000 }, { mode: 'Onsite', family: true, place: 'abroad' }).fee).toBe(40_000);
    expect(groupPrice({ online_fee: 50_000, onsite_fee: 40_000 }, { mode: 'Hybrid', place: 'abroad' }).fee).toBe(50_000);
  });
  it('carries the price into the part payment', () => {
    const t = resolveProgramTuitionContext(atPrice(page, on('2027-01-10'), 'Online'), 'Online', 'installment');
    expect(t).toMatchObject({ totalTuition: 45_000, defaultCharge: 22_500 });
  });
});

describe('when it meets', () => {
  it('says the times in Nigeria', () => expect(classTimes(group)).toBe('Saturdays, 4pm to 6pm, Nigerian time'));
  it('says nothing it does not know', () => expect(classTimes({})).toBe(''));
  it('knows other places, and the Saturday their clocks have moved', () => {
    const at = (zone: string) => startElsewhere(group, '2027-01-23', '2027-03-20', zone);
    expect(at('Europe/London')).toEqual({ time: '3pm' });
    expect(at('Asia/Dubai')).toEqual({ time: '7pm' });
    expect(at('America/New_York')).toEqual({ time: '10am', then: { time: '11am', from: '20 March' } });
  });
  it('is quiet without a start time or a date', () => {
    expect(startElsewhere({}, '2027-01-23', null, 'Europe/London')).toBeNull();
    expect(startElsewhere(group, null, null, 'Europe/London')).toBeNull();
  });
});

/** Answers each question with the rows that fit it, the way the real table does. */
function db(tables: Record<string, Array<Record<string, any>>>) {
  const like = (v: unknown, p: string) => new RegExp(`^${p.replace(/\\([%_\\])/g, (_, c) => `\u0000${c.charCodeAt(0)};`).replace(/[.*+?^${}()|[\]]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.').replace(/\u0000(\d+);/g, (_, n) => `\\${String.fromCharCode(Number(n))}`)}$`, 'is').test(String(v ?? ''));
  return { from: (name: string) => {
    let rows = tables[name] ?? [];
    const q: any = {
      select: () => q, order: () => q, limit: () => q,
      eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q; },
      in: (c: string, v: unknown[]) => { rows = rows.filter((r) => v.includes(r[c])); return q; },
      ilike: (c: string, p: string) => { rows = rows.filter((r) => like(r[c], p)); return q; },
      then: (ok: any, no: any) => Promise.resolve({ data: rows, error: null }).then(ok, no),
    };
    return q;
  } } as any;
}
const row = (id: string, status: string, more = {}) => ({ id, status, is_deleted: false, full_name: `Testa ${id}`, parent_email: 'p@example.com', parent_phone: '+2348010000001', notes: `x [SpecialPage: ${page.id}]`, updated_at: new Date().toISOString(), created_at: '2027-01-03', ...more });

describe('places', () => {
  it('counts who holds one', async () => {
    const prospective_students = [
      row('a', 'paid'), row('b', 'partially_paid'), row('c', 'pending_verification'), row('d', 'unpaid'),
      row('old', 'unpaid', { updated_at: '2026-12-01T00:00:00Z' }), row('wait', 'enquiry'), row('gone', 'paid', { is_deleted: true }), row('other', 'paid', { notes: '[SpecialPage: 999]' }),
    ];
    expect(await placesTaken(db({ prospective_students }), page)).toBe(4);
    expect(await placesTaken(db({ prospective_students }), page, 'd')).toBe(3);
    expect(await leftIn(db({ prospective_students }), page)).toBe(4);
    expect(await leftIn(db({ prospective_students }), { id: page.id, content: {} })).toBeNull();
  });
  it('never goes below none', () => { expect(placesLeft(group, 9)).toBe(0); expect(placesWords(0)).toBe('This group is full'); expect(placesWords(1)).toBe('1 place left'); });
  it('lists only the families who asked to wait', async () => {
    const prospective_students = [row('a', 'enquiry', { notes: `[SpecialPage: ${page.id}] [Waiting list]` }), row('b', 'enquiry')];
    expect((await waitingFor(db({ prospective_students }), page)).map((w) => w.id)).toEqual(['a']);
  });
  it('lets a waiting family register later on the same record', () => expect(classifyRegistrationDuplicate([row('a', 'enquiry')]).kind).toBe('reuse'));
});

describe('the family price', () => {
  const ask = (tables: Record<string, any[]>, who = {}) => isFamily(db(tables), page, { email: 'p@example.com', phoneTail: '8010000001', studentName: 'Testa New', ...who });
  it('is for a brother or sister who holds a place', async () => {
    expect(await ask({ prospective_students: [row('Brother', 'paid')] })).toBe(true);
    expect(await ask({ prospective_students: [row('Brother', 'unpaid')] })).toBe(false);
  });
  it('is not given for the same child twice', async () => expect(await ask({ prospective_students: [row('x', 'paid', { full_name: 'testa  new' })] })).toBe(false));
  it('is for a child we teach at a partner school', async () => {
    const learner = { id: 's', enrollment_type: 'school', is_active: true, is_deleted: false, parent_email: null, parent_phone: '08010000001' };
    expect(await ask({ students: [learner] })).toBe(true);
    expect(await ask({ students: [{ ...learner, is_active: false }] })).toBe(false);
    expect(await ask({ students: [{ ...learner, enrollment_type: 'online' }] })).toBe(false);
  });
  it('cannot be won with search signs', async () => {
    expect(await ask({ prospective_students: [row('Brother', 'paid')] }, { email: '%@%', phoneTail: '%%%%%%%%%%' })).toBe(false);
  });
});

describe('paying by the month', () => {
  const page = { starts_on: '2027-01-23', ends_on: '2027-03-20', content: { group: { pay_monthly: true } } } as any;
  it('asks for the rest four weeks after the class starts, or after joining late, never after the last class', () => {
    expect([restDueOn(page, '2027-01-05'), restDueOn(page, '2027-02-06'), restDueOn(page, '2027-03-13')]).toEqual(['2027-02-20', '2027-03-06', '2027-03-20']);
    expect(restDueOn({ ...page, content: { group: {} } } as any, '2027-01-05')).toBeNull();
    expect(sayDue('2027-02-20')).toBe('20 February');
  });
});
