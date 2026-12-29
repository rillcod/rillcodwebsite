import { describe, expect, it, vi } from 'vitest';
import { priceTerms } from './load-who-paid';
import { whoPaidHtml } from './print-who-paid';
import { isReceiptPhoto, receiptPhotoKey, schoolOfPhoto } from './receipt-photo';
import { markWithFees, putPayment } from './record-payment';
import { feeLink, readFeeLink, phoneLink, readPhoneLink } from '@/lib/practice/link';
import { allPayers, asksUs, claimIsFull, docReceipts, docsIntoList, feeFor, gradeChoices, gradesOf, narrow, sayTo, lineUp, mayRemind, owes, proofOf, reminderWords, share, totals, watched, whoIsIt, type ListRow, type Member, type PriceTerms, type WhoPaidData } from './who-paid';

vi.mock('server-only', () => ({}));
const terms: PriceTerms = { how: 'receipt', fee: 20000, classPrices: { 'JSS 2': '15000' }, people: {}, keep: 0, pct: 70, online: false };
const m = (id: string, name: string, grade = 'Basic 4'): Member => ({ id, name, grade, classId: 'c1', className: 'Hill · Basic 1-6' });
const members = [m('1', 'Jotham Ikharo'), m('2', 'Ada Obi'), m('3', 'Bola Ade', 'JSS 2'), m('4', 'Chidi Eze')];
const row = (uid: string, full_name: string, o: Partial<ListRow> = {}): ListRow => ({ uid, student_id: null, full_name, class_label: 'Basic 4', amount: 20000, receipt_no: uid, payment_date: '2026-10-05', on_system: false, ...o });
const by = { name: 'Teacher One', on: '2026-10-06T09:00:00.000Z' };
const page = (o: Partial<Parameters<typeof lineUp>[0]> = {}): WhoPaidData => ({ ...lineUp({ members, rows: [], terms, ...o }), schoolId: 's', schoolName: 'Hill <School>', term: { key: '2026-1', label: 'First Term 2026/2027', current: true }, choices: [], terms: o.terms ?? terms, termsFrom: 'saved', mayRecord: true, auto: null, bend: null, river: null, sent: { list: [], invoices: 0 } });

describe('who has paid', () => {
  it('joins a name in another order, and asks when it is not certain', () => {
    expect(whoIsIt({ full_name: 'Obi Ada', student_id: null }, members).member?.id).toBe('2');
    const near = whoIsIt({ full_name: 'Bolla Ade', student_id: null }, members);
    expect(near.member).toBeNull();
    expect(near.maybe?.id).toBe('3');
    expect(whoIsIt({ full_name: 'Bolla Ade', student_id: null, apart: ['3'] }, members).maybe).toBeNull();
  });
  it('never guesses between two learners with the same name', () => {
    expect(whoIsIt({ full_name: 'Ada Obi', student_id: null }, [m('1', 'Ada Obi'), m('2', 'Ada Obi')]).member).toBeNull();
  });
  it('shows paid, part, none, free and payers with no class', () => {
    const d = page({ rows: [row('1', 'Ada Obi'), row('2', 'Bola Ade', { amount: 5000 }), row('3', 'Zara Tom')], terms: { ...terms, people: { 4: 0 } } });
    expect(Object.fromEntries(d.classes[0].people.map((p) => [p.name, p.state]))).toEqual({ 'Ada Obi': 'paid', 'Bola Ade': 'part', 'Chidi Eze': 'free', 'Jotham Ikharo': 'none' });
    expect(d.notInClass.map((n) => n.name)).toEqual(['Zara Tom']);
    expect(totals(d)).toMatchObject({ learners: 4, paid: 1, part: 1, none: 1, free: 1, received: 45000, rillcod: 31500, toCome: 30000 });
  });
  it('says when a receipt number is used twice, here or in another term', () => {
    const d = page({ rows: [row('a', 'Ada Obi', { receipt_no: '0250' }), row('b', 'Bola Ade', { receipt_no: '250' }), row('c', 'Chidi Eze', { receipt_no: '9' })], elsewhere: [{ label: 'Third Term', rows: [row('z', 'Someone', { receipt_no: '9' })] }] });
    const again = Object.fromEntries(d.classes[0].people.map((p) => [p.id, p.payments[0]?.again]));
    expect(again[2]).toContain('Bola Ade');
    expect(again[4]).toContain('Third Term');
  });
  it('uses the class price', () => { expect(feeFor(terms, 'JSS 2')).toBe(15000); expect(feeFor(terms, 'Basic 1')).toBe(20000); });
  it('takes facilities off first, then the percentage, to the exact naira', () => {
    expect(share([20000, 20000, 0], { ...terms, keep: 5000, pct: 65 })).toEqual({ payers: 2, received: 40000, facilities: 10000, rillcod: 19500, school: 20500 });
  });
  it('counts a portal payment once, never as money the school holds, and hides its amount from a school', () => {
    const portal = [{ id: '2', receipt: '77', date: '2026-10-01', amount: 20000 }];
    expect(totals(page({ rows: [row('77', 'Ada Obi')], portal })).direct).toBe(0);
    expect(totals(page({ portal }))).toMatchObject({ direct: 20000, received: 0, withSchool: 0, paid: 1 });
    expect(page({ portal, hideFamilyAmounts: true }).classes[0].people.find((p) => p.id === '2')!.payments[0].amount).toBeNull();
  });
  it('works out what the school is still holding', () => {
    const d = { ...page({ rows: [row('1', 'Ada Obi')] }), sent: { list: [{ uid: 'h', term: '2026-1', date: '2026-11-01', amount: 4000, note: '', by }], invoices: 1000 } };
    expect(totals(d)).toMatchObject({ rillcod: 14000, sent: 5000, withSchool: 9000 });
    expect(watched(d)).toMatchObject({ paid: 1, payers: 4, withSchool: 9000, noPhoto: 1, last: by, unchecked: d.waiting.length });
  });
});

describe('writing payments', () => {
  const learner = { id: '2', name: 'Ada Obi', classLabel: 'Basic 4' };
  it('marks who paid with the school fees once, and never takes off a receipt', () => {
    const rows = markWithFees([row('1', 'Ada Obi', { student_id: '2' })], [{ ...learner, fee: 20000 }, { id: '1', name: 'Jotham Ikharo', classLabel: 'Basic 4', fee: 20000 }], true, by, () => 'n');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ student_id: '1', via: 'school', amount: 20000, payment_date: '2026-10-06', by });
    expect(markWithFees(rows, [{ ...learner, fee: 1 }, { id: '1', name: '', classLabel: '', fee: 1 }], false, by, () => 'x').map((r) => r.uid)).toEqual(['1']);
  });
  it('completes a payment and keeps its photo', () => {
    const [r] = putPayment([row('1', 'Obi A', { photo: 'p' })], { learner, uid: '1', receipt: ' 88 ', date: '2026-10-02', amount: 5, photo: null, by }, () => 'n');
    expect(r).toMatchObject({ uid: '1', full_name: 'Obi A', student_id: '2', receipt_no: '88', photo: 'p', by });
  });
  it('keeps photos under their own school', () => {
    const s = '8f180c70-60f8-4112-a79d-6beda13f3413', key = receiptPhotoKey(s, 'ce22e493-24b0-475b-b0d6-fafac73018b4', 'image/webp')!;
    expect(schoolOfPhoto(key)).toBe(s);
    expect(isReceiptPhoto(key, s)).toBe(true);
    expect(isReceiptPhoto(key, 'ce22e493-24b0-475b-b0d6-fafac73018b4')).toBe(false);
    expect(schoolOfPhoto('reports/x.pdf')).toBeNull();
    expect(schoolOfPhoto(`payments/receipt-photos/${s}/../../secret.jpg`)).toBeNull();
    expect(receiptPhotoKey(s, 'x', 'text/html')).toBeNull();
  });
});

describe('price and sharing', () => {
  const rec = (kind: string, payload: unknown) => ({ kind, payload, deleted: false, updatedAt: '' }) as any;
  it('does not believe an old default percentage until somebody saves it', () => {
    expect(priceTerms([rec('sbs_pricing', { unitPrice: '20000', rillcodPct: '15' })], null)).toMatchObject({ terms: { fee: 20000, pct: 70 }, from: 'usual' });
    expect(priceTerms([rec('sbs_pricing', { unitPrice: '20000', rillcodPct: '65', keep: 5000, how: 'school' })], null)).toMatchObject({ terms: { pct: 65, keep: 5000, how: 'school' }, from: 'saved' });
  });
  it('reads the price back from the last invoice', () => {
    expect(priceTerms([], null, [{ amount: 322000, metadata: { student_count: 23, commission_rate: 70 } }])).toMatchObject({ terms: { fee: 20000, pct: 70, how: 'school' }, from: 'invoice' });
  });
});

describe('reminders and paper', () => {
  it('waits a week, each way on its own', () => {
    const reach = { email: true, phone: true, tel: '2348031234567', parent: 'Mrs Obi', last: { email: '2026-10-01', whatsapp: null } };
    expect([mayRemind(reach, 'email', '2026-10-05'), mayRemind(reach, 'email', '2026-10-08'), mayRemind(reach, 'whatsapp', '2026-10-05'), mayRemind(undefined, 'email', '2026-10-05')]).toEqual([false, true, true, false]);
  });
  it('never says a family owes', () => { for (const how of ['receipt', 'school'] as const) expect(reminderWords({ how, term: 'T', school: 'S' })).not.toMatch(/owe|overdue|debt|outstanding|must/i); });
  it('prints a branded list with only what was chosen', () => {
    const d = page({ rows: [row('1', 'Ada Obi')] });
    const all = whoPaidHtml(d, { who: 'all', classes: null, amounts: true, sharing: true, sign: true, note: '' }, { logo: '/l.png', date: 'today' });
    expect(all).toContain('Hill &lt;School&gt;');
    expect(all).toContain('TECHNOLOGIES');
    expect(all).toContain('To send to Rillcod');
    const some = whoPaidHtml(d, { who: 'unpaid', classes: null, amounts: false, sharing: false, sign: false, note: '' }, { logo: '', date: '' });
    expect(some).not.toContain('Ada Obi');
    expect(some).not.toContain('To send to Rillcod');
    // Nobody on this list paid, so there is no status, receipt or date unless it is asked for.
    for (const word of ['Status', 'Receipt and date', 'Not yet</td>']) expect(some).not.toContain(word);
    const less = { classes: null, sharing: false, sign: false, note: '' };
    expect(whoPaidHtml(d, { ...less, who: 'unpaid', amounts: false, status: true, receipts: true }, { logo: '', date: '' })).toContain('Status');
    const due = whoPaidHtml(d, { ...less, who: 'unpaid', amounts: true }, { logo: '', date: '' });
    for (const word of ['To pay', 'Total to pay', '₦20,000']) expect(due).toContain(word);
    const one = whoPaidHtml(d, { ...less, who: 'unpaid', amounts: true, oneList: true, about: 'Secondary' }, { logo: '', date: '' });
    expect(one.match(/<section class="class">/g)).toHaveLength(1);
    expect(one).toContain('<span>Secondary');
  });

  it('waits for a person when a family says it paid, and never reminds that family meanwhile', () => {
    const claim = { uid: 'sent-1', term: '2026-1', learner: '2', amount: 20000, receipt: '', date: '', photo: null, on: '2026-10-06T09:00:00.000Z' };
    const ada = (o: Partial<Parameters<typeof lineUp>[0]>) => page({ claims: [claim], ...o }).classes.flatMap((c) => c.people).find((p) => p.id === '2')!;
    expect([ada({}).state, asksUs(ada({})), owes(ada({}))]).toEqual(['none', true, false]);
    expect(owes(ada({ claims: [{ ...claim, no: by }] }))).toBe(true);
    const approved = ada({ rows: [row('sent-1', 'Ada Obi', { student_id: '2', amount: 5000 })] });
    expect([approved.state, approved.claim]).toEqual(['part', undefined]);
  });

  it('leaves alone a family a person stopped', () => {
    expect(page({ quiet: ['2'] }).classes.flatMap((c) => c.people).filter(owes).map((p) => p.id)).not.toContain('2');
  });

  it('counts money paid online as already with Rillcod, and says what the school is due', () => {
    const t = totals(page({ rows: [row('online-9', 'Ada Obi', { student_id: '2', via: 'online' })] }));
    expect([t.received, t.rillcod, t.online, t.withSchool, t.extra]).toEqual([20000, 14000, 20000, 0, 6000]);
  });

  it('prints parents\' numbers only when asked', () => {
    const reach = new Map([['2', { email: false, phone: true, tel: '2348031234567', parent: 'Mrs Obi', last: { email: null, whatsapp: null } }]]);
    const paper = (phones: boolean) => whoPaidHtml(page({ reach }), { who: 'all', classes: null, amounts: true, phones, sharing: true, sign: true, note: '' }, { logo: '', date: '' });
    expect(paper(true)).toContain('0803 123 4567');
    expect(paper(false)).not.toContain('0803');
  });

  it('opens a family link only as it was made', () => {
    process.env.PRACTICE_LINK_SECRET = 'test';
    const id = '2f8bbc82-2573-4cd9-9ddc-e3c46d910c64', link = feeLink(id, '2026-1');
    expect(readFeeLink(link)).toEqual({ learnerId: id, term: '2026-1' });
    expect(readFeeLink(`${link.slice(0, -2)}${link.endsWith('AA') ? 'BB' : 'AA'}`)).toBeNull();
  });
});

describe('each term and each class by itself', () => {
  const rooms = new Map([['c1', { teacher: 'Mr One', mine: true }], ['c2', { teacher: 'Mrs Two', mine: false }]]);
  const two = [...members, { ...m('5', 'Ngozi Udo', 'JSS 1'), classId: 'c2', className: 'Hill · JSS 1-3' }];
  it("keeps last session's learners apart until they are checked or pay", () => {
    const list = members.map((x) => (x.id === '1' || x.id === '2' ? { ...x, unchecked: true as const } : x));
    const data = page({ members: list, rows: [row('9', 'Ada Obi')] });
    expect(data.waiting.map((p) => p.name)).toEqual(['Jotham Ikharo']);
    expect(totals(data)).toMatchObject({ learners: 3, paid: 1, none: 2 });
    expect(allPayers(data)).toHaveLength(4);
  });
  it('asks about a badly copied name and never decides it', () => {
    const near = whoIsIt({ full_name: 'Ikhuru Jotham', student_id: null }, members);
    expect(near.member).toBeNull();
  });
  it('notices a newer class on a receipt, never an older one', () => {
    const people = (rows: ListRow[]) => page({ rows }).classes[0].people;
    expect(people([row('9', 'Ada Obi', { class_label: 'Basic 5' })]).find((p) => p.id === '2')?.newGrade).toBe('Basic 5');
    expect(people([row('9', 'Ada Obi', { class_label: 'Basic 3' })]).find((p) => p.id === '2')?.newGrade).toBeUndefined();
  });
  it('counts only the classes and grade chosen', () => {
    const data = page({ members: two, rooms, rows: [row('9', 'Ngozi Udo'), row('8', 'Nobody Known')] });
    expect(totals(narrow(data, { mine: true }))).toMatchObject({ learners: 4, paid: 0, received: 0 });
    expect(totals(narrow(data, { klass: 'c2' }))).toMatchObject({ learners: 1, paid: 1, received: 20000 });
    expect(gradesOf(data)).toEqual(['Basic 4', 'JSS 1', 'JSS 2']);
    expect(gradeChoices(data).map((g) => g.name)).toEqual(['Primary', 'Secondary', 'Basic 4', 'JSS 1', 'JSS 2']);
    expect(gradesOf(narrow(data, { grade: 'secondary' }))).toEqual(['JSS 1', 'JSS 2']);
    expect(gradesOf(narrow(data, { grade: 'primary' }))).toEqual(['Basic 4']);
    expect(narrow(data, { grade: 'JSS 2' }).classes.flatMap((c) => c.people.map((p) => p.name))).toEqual(['Bola Ade']);
  });
  it('tells a family its own child, class and what was seen', () => {
    const words = reminderWords({ how: 'receipt', term: 'First Term', school: 'Hill' });
    const one = page({ rows: [row('9', 'Ada Obi', { amount: 5000 })] }).classes[0].people.find((p) => p.id === '2')!;
    const said = sayTo(words, one);
    expect(said).toContain('Ada Obi in Basic 4');
    expect(said).toContain('₦5,000');
    expect(said).toContain('₦15,000 is still to come');
    expect(said).not.toMatch(/[{}]|owe|debt|overdue|outstanding/i);
    // Words saved before this change still work.
    expect(sayTo('Hello, {child} is learning.', one)).toBe('Hello, Ada Obi is learning.');
  });
});

describe('the billing document and the payment list are one', () => {
  const doc = (id: string, receipt: string) => ({ id, receipt, date: '2026-10-07', amount: 20000 });
  const find = (o: Parameters<typeof page>[0], id: string) => page(o).classes.flatMap((c) => c.people).find((p) => p.id === id)!;
  it('shows a receipt written only in the billing document as paid', () => {
    expect(find({ docs: [doc('2', '777')] }, '2')).toMatchObject({ state: 'paid', payments: [{ receipt: '777', inDoc: true }] });
  });
  it('never counts the same receipt twice, and says both agree', () => {
    const one = find({ rows: [row('777', 'Ada Obi')], docs: [doc('2', '0777')] }, '2');
    expect(one.payments).toHaveLength(1);
    expect(proofOf(one.payments[0])).toBe('Billing document');
  });
  it('uses the document to tell whose badly copied name it is', () => {
    expect(find({ rows: [row('777', 'Ikharu Jotham')], docs: [doc('1', '777')] }, '1').state).toBe('paid');
  });
  it('points out two different numbers for one learner', () => {
    const one = find({ rows: [row('555', 'Ada Obi')], docs: [doc('2', '777')] }, '2');
    expect(one.payments).toHaveLength(1);
    expect(proofOf(one.payments[0])).toBe('Billing document says 777');
  });
  it('opens a phone list link for 30 minutes and for its own place only', () => {
    const me = '11111111-1111-4111-8111-111111111111', room = '22222222-2222-4222-8222-222222222222', until = Date.parse('2026-12-28T10:30:00Z');
    const token = phoneLink(me, { classId: room }, until);
    expect(token.length).toBeLessThanOrEqual(90);
    expect(readPhoneLink(token, until - 1000)).toEqual({ ownerId: me, classId: room, schoolId: null });
    expect(readPhoneLink(token, until + 1000)).toBeNull();
    expect(readPhoneLink(`${token.slice(0, -2)}AA`, until - 1000)).toBeNull();
  });
  it('knows when a parent sent only a photo', () => {
    const c = { uid: 'sent-1', term: '2026-1', learner: '2', receipt: '', date: '', photo: 'x', on: '2026-12-01' };
    expect([claimIsFull({ ...c, amount: 0 }), claimIsFull({ ...c, amount: 5000 })]).toEqual([false, true]);
  });
  it('puts document receipts in the one list, follows changes there, and never touches what a person wrote', () => {
    const who = new Map([['1', { name: 'Jotham', classLabel: 'JSS 1' }], ['2', { name: 'Ada Obi', classLabel: 'Basic 3' }]]);
    const first = docsIntoList([], [doc('2', '7')], who);
    expect(first).toMatchObject([{ uid: 'doc-2', receipt_no: '7', class_label: 'Basic 3' }]);
    const more = docsIntoList(first, [doc('2', '777')], who);
    expect(more).toMatchObject([{ uid: 'doc-2', receipt_no: '777' }]);
    expect(docsIntoList(more, [], who)).toEqual([]);
    const written = [{ ...more[0], by: { name: 'Zainab', on: '2026-10-08' } }];
    expect(docsIntoList(written, [doc('2', '999')], who)).toEqual(written);
  });
  it('fills a blank row, and clears only that when the document is cleared', () => {
    const who = new Map([['2', { name: 'Ada Obi', classLabel: 'Basic 3' }]]);
    const blank = [{ uid: 'a', student_id: '2', full_name: 'Ada Obi', class_label: 'Basic 3', amount: 20000, receipt_no: '', payment_date: '', on_system: true }];
    const filled = docsIntoList(blank, [doc('2', '777')], who);
    expect(filled).toMatchObject([{ uid: 'a', receipt_no: '777' }]);
    expect(docsIntoList(filled, [], who)[0]).toMatchObject({ uid: 'a', receipt_no: '' });
  });
  it('does not read a price without a receipt as a payment', () => {
    expect(docReceipts({ a: { receiptNo: '', amount: '20000' }, b: { receiptNo: '5' } }, 20000)).toEqual([{ id: 'b', receipt: '5', date: '', amount: 20000 }]);
  });
});
