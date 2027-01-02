import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ left: 3 as number | null, family: false, page: null as any, saved: [] as any[], asked: [] as any[], lead: [] as any[], booked: [] as any[], busy: [] as any[], known: null as any, mail: [] as any[], told: [] as any[] }));
vi.mock('@/lib/special-programs/free-lesson', () => ({ tellAboutFreeLesson: async (_: unknown, x: any) => { state.told.push(x); } }));
vi.mock('@/lib/special-programs/private-bookings', () => ({ bookingsOf: async () => state.booked, teachersBusy: async () => state.busy, ofChild: (all: any[], who: any) => all.filter((b) => b.child === who.child && b.email === who.email) }));
vi.mock('@/config/env', () => ({ env: { PAYSTACK_SECRET_KEY: 'test' } }));
vi.mock('@/lib/special-programs/queries', () => ({ getSpecialProgramBySlug: async () => state.page, getSpecialProgramById: async () => state.page, getFeaturedSpecialProgram: async () => state.page }));
vi.mock('@/lib/special-programs/places', async (real) => ({ ...(await real<object>()), leftIn: async () => state.left, isFamily: async () => state.family, WAITING_TAG: '[Waiting list]', PAYING_MINUTES: 30 }));
vi.mock('@/proxies/rateLimit.proxy', () => ({ checkCustomRateLimit: async () => {}, getClientIp: () => '127.0.0.1' }));
vi.mock('@/lib/crm/intake-capture', () => ({ captureIntakeLead: async (_: unknown, x: any) => { state.lead.push(['lead', x]); }, captureDroppedFromProspect: async () => { state.lead.push(['owes']); } }));
vi.mock('@/lib/finance/supersede-pending', () => ({ supersedePendingAttempts: async () => ({}) }));
vi.mock('@/lib/payments/pending-transaction', () => ({ createPendingPayment: async (_: unknown, x: any) => { state.asked.push(x); return { ok: true, data: { id: 'tx' } }; }, removePendingPayment: async () => {} }));
vi.mock('@/lib/registration/payment-link-email', () => ({ sendRegistrationPaymentEmail: async (x: any) => { state.mail.push(x); return { delivered: true }; } }));
vi.mock('@/lib/registration/native-enrolment-email', () => ({ sendNativeEnrolmentAcknowledgement: async () => ({ delivered: true }) }));
vi.mock('@/lib/summer-school/admin-ops-notify', () => ({ notifySpecialProgramAdminOps: async () => {} }));
vi.mock('@/lib/summer-school/admin', () => ({ getSummerSchoolAdminClient: () => ({ from: () => {
  const q: any = { insert: (x: any) => { state.saved.push(x); return q; }, update: () => q, single: async () => ({ data: { id: 'p1234567' }, error: null }), maybeSingle: async () => ({ data: state.known }), then: (ok: any) => Promise.resolve({ data: [], error: null }).then(ok) };
  for (const k of ['select', 'eq', 'ilike', 'in', 'order', 'limit', 'contains']) q[k] = () => q;
  return q;
} }) }));

import { POST } from './route';

const ask = async (more = {}) => {
  const res = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ special_program_slug: 'club', student_name: 'Testa Learner', parent_name: 'Testa Parent', parent_phone: '+2348010000001', parent_email: 't@example.com', age: 11, preferred_mode: 'Online', payment_plan: 'full', payment_method: 'paystack', parent_consent: true, ...more }) }) as any);
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  Object.assign(state, { left: 3, family: false, saved: [], asked: [], lead: [], booked: [], busy: [], known: null, mail: [], told: [] });
  state.page = { id: '11111111-1111-4111-8111-111111111111', slug: 'club', title: 'Club', is_published: true, registration_deadline: null, ends_on: null, online_fee: 50_000, onsite_fee: 0, deposit_percent: 50, program_id: null,
    content: { group: { places: 8, online_only: true, family_fee: 45_000, abroad: { uk: { times: 2.5, rate: 1_762 }, abroad: { times: 3.25, rate: 1_389 } } } } };
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: true, data: { authorization_url: 'https://pay' } }))));
});

describe('joining a small group', () => {
  it('asks for the usual price, the family price or the abroad price', async () => {
    await ask(); state.family = true; await ask(); await ask({ lives: 'uk' }); await ask({ lives: 'abroad' });
    expect(state.asked.map((a) => a.amount)).toEqual([50_000, 45_000, 125_000, 162_500]);
    expect(state.saved[2].notes).toContain('[Price for families in the UK]');
    expect(state.saved[1].notes).toContain('[Family price]');
  });
  it('locks half of the family price when paid in parts', async () => {
    state.family = true; await ask({ payment_plan: 'installment' });
    expect(state.asked[0]).toMatchObject({ amount: 22_500, metadata: { total_tuition: 45_000, balance_due: 22_500 } });
  });
  it('takes the usual price by the month, and the lower prices only when paid at once', async () => {
    state.family = true; state.page.content.group.pay_monthly = true;
    await ask({ payment_plan: 'installment' }); await ask(); await ask({ payment_plan: 'installment', lives: 'uk' });
    expect(state.asked.map((a) => [a.amount, a.metadata.total_tuition])).toEqual([[25_000, 50_000], [45_000, 45_000], [62_500, 125_000]]);
    expect(state.saved[0].notes).not.toContain('Family price');
  });
  it('takes a receipt for a monthly payment, with the day the rest is due, and no part payment at the lower price', async () => {
    state.family = true; Object.assign(state.page, { starts_on: '2099-01-23', ends_on: '2099-03-20' }); state.page.content.group.pay_monthly = true;
    const sent = { payment_method: 'bank_transfer', payment_reference: 'ABC12345' };
    expect((await ask({ ...sent, payment_plan: 'installment', transfer_amount: 25_000 })).body).toMatchObject({ success: true, balanceDue: 25_000, balanceDueOn: '2099-02-20' });
    expect(state.mail[0].balanceDueOn).toBe('20 February');
    expect((await ask({ ...sent, transfer_amount: 25_000 })).status).toBe(400);
    expect((await ask({ ...sent, transfer_amount: 45_000 })).body).toMatchObject({ success: true, balanceDue: 0, balanceDueOn: null });
    expect(state.asked.map((a) => [a.amount, a.metadata.total_tuition])).toEqual([[25_000, 50_000], [45_000, 45_000]]);
  });
  it('takes no money when the group is full', async () => {
    state.left = 0;
    expect(await ask()).toMatchObject({ status: 409, body: { full: true } });
    expect([state.saved, state.asked]).toEqual([[], []]);
  });
  it('keeps a waiting family without asking them to pay', async () => {
    state.left = 0;
    expect((await ask({ waiting_list: true })).body).toEqual({ success: true, waiting: true });
    expect(state.saved[0]).toMatchObject({ status: 'enquiry' });
    expect(state.saved[0].notes).toContain('[Waiting list]');
    expect(state.asked).toEqual([]);
    expect(state.lead.map((l) => l[0])).toEqual(['lead']);
  });
  it('offers the place when one has opened', async () => expect(await ask({ waiting_list: true })).toMatchObject({ status: 409, body: { places_left: 3 } }));
  it('refuses a centre seat, and a bank transfer from abroad', async () => {
    expect((await ask({ preferred_mode: 'Onsite' })).status).toBe(400);
    expect((await ask({ lives: 'uk', payment_method: 'bank_transfer', payment_reference: 'ABC12345' })).status).toBe(400);
  });
  it('leaves a programme without a group as it was', async () => {
    Object.assign(state.page, { content: {}, onsite_fee: 40_000 }); state.left = null;
    await ask({ preferred_mode: 'Onsite', lives: 'abroad' });
    expect(state.asked[0].amount).toBe(40_000);
  });
});

describe('booking private lessons', () => {
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const times = [{ day: 'Tuesday', start: '16:00' }, { day: 'Thursday', start: '16:00' }];
  const booking = (until: string) => ({ id: 'old-one', child: 'Testa Learner', email: 't@example.com', status: 'paid', place: 'nigeria', booking: { times, teacher: 'ada', months: 1, from: day(-20), until } });
  beforeEach(() => {
    state.left = null;
    state.page.content = { group: { online_only: true, abroad: { uk: { times: 2.5, rate: 1_762 }, abroad: { times: 3.25, rate: 1_389 } } }, private: { minutes: 90, per_week: 2, plans: [{ months: 1, fee: 90_000 }, { months: 3, fee: 255_000 }], teachers: [{ id: 'ada', name: 'Ada', times }] } };
  });
  it('charges the plan in full and keeps the times, teacher and dates', async () => {
    expect((await ask({ months: 3, times, payment_plan: 'installment' })).status).toBe(200);
    expect(state.asked[0]).toMatchObject({ amount: 255_000 });
    expect(state.saved[0].notes).toMatch(/\[Lessons: Tuesday 16:00, Thursday 16:00\] \[Teacher: ada\] \[Months: 3\]/);
  });
  it('takes no money for a time that has gone, or a choice that is not whole', async () => {
    expect((await ask({ months: 1, times: times.slice(1) })).status).toBe(400);
    expect((await ask({ months: 2, times })).status).toBe(400);
    state.busy = [{ teacher: 'ada', day: 'Tuesday', start: '16:00', end: '17:30' }];
    expect(await ask({ months: 1, times })).toMatchObject({ status: 409, body: { times_gone: true } });
    expect(state.asked).toEqual([]);
  });
  it('does not sell a second month too early, but does near the end', async () => {
    state.booked = [booking(day(20))];
    expect((await ask({ months: 1, times })).status).toBe(409);
    state.booked = [booking(day(5))];
    expect((await ask({ months: 1, times })).status).toBe(200);
    expect(state.saved[0].notes.match(/\[From: ([^\]]+)/)[1] > day(5)).toBe(true);
  });
  it('carries on with the details we already have, not what the link sends', async () => {
    state.booked = [booking(day(5))];
    state.known = { full_name: 'Testa Learner', parent_name: 'Testa Parent', parent_phone: '+2348010000001', parent_email: 't@example.com', age: 11, gender: null, grade: null };
    expect((await ask({ months: 1, times, again: 'old-one', student_name: '', parent_name: '', parent_phone: '', parent_email: '', age: null })).status).toBe(200);
    expect(state.saved[0]).toMatchObject({ full_name: 'Testa Learner', parent_email: 't@example.com', age: 11 });
    expect(state.asked[0].amount).toBe(90_000);
  });
  it('writes every chosen time, the first lesson and the teacher in the email', async () => {
    await ask({ months: 1, times });
    const rows = Object.fromEntries(state.mail[0].details.map((d: any) => [d.label, d.value]));
    expect(rows).toMatchObject({ Lessons: '1 month, twice a week (8 lessons)', 'Every week': 'Tuesday and Thursday, 4:00pm to 5:30pm, Nigerian time', Teacher: 'Ada' });
    expect(rows['First lesson']).toMatch(/^(Tuesday|Thursday) \d+ \w+$/);
    expect(Object.values(rows).every(Boolean)).toBe(true);
    await ask({ months: 1, times, lives: 'abroad' });
    expect(state.asked[1].amount).toBe(292_500);
    expect(state.mail[1].cardOnly).toBe(true);
  });
  it('sells once a week and twice a week apart', async () => {
    state.page.content.private.plans.unshift({ months: 1, per_week: 1, fee: 40_000 });
    await ask({ months: 1, per_week: 1, times: times.slice(0, 1) });
    await ask({ months: 1, per_week: 2, times });
    expect(state.asked.map((a) => a.amount)).toEqual([40_000, 90_000]);
    expect((await ask({ months: 1, per_week: 1, times })).status).toBe(400);
  });
  it('books one free lesson without money, once for each child', async () => {
    const free = { months: 0, per_week: 1, times: times.slice(0, 1) };
    expect((await ask(free)).status).toBe(400);
    state.page.content.private.trial_minutes = 30;
    expect((await ask(free)).body).toMatchObject({ success: true, free_lesson: expect.stringMatching(/^Tuesday \d+ \w+, 4:00pm$/) });
    expect(state.saved[0]).toMatchObject({ status: 'enquiry' });
    expect([state.asked, state.mail]).toEqual([[], []]);
    expect(state.told[0]).toMatchObject({ teacherId: 'ada', child: 'Testa Learner' });
  });
  it('keeps a family whom no time suits, with what they would like, and asks for no money', async () => {
    expect((await ask({ waiting_list: true, wants: '1 month, twice a week. Weekdays [Teacher: ada] after 5pm' })).body).toEqual({ success: true, waiting: true });
    expect(state.saved[0]).toMatchObject({ status: 'enquiry' });
    expect(state.saved[0].notes).toMatch(/\[Waiting list\] \[Wants: 1 month, twice a week\. Weekdays Teacher: ada after 5pm\]/);
    expect([state.asked, state.mail, state.told]).toEqual([[], [], []]);
  });
  it('will not carry on lessons it does not know', async () => expect((await ask({ months: 1, times, again: 'made-up' })).status).toBe(404));
});
