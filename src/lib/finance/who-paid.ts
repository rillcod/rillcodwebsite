import { classifyBillingSection, extractParentGrade, normalizeCollectionClass } from '@/lib/billing/class-grouping';
import type { ManualSheetEntry } from '@/lib/billing/statement-html';
import { rankLearners } from '@/lib/students/learner-match';

/**
 * Who has paid, class by class. The learner list in the billing documents stays the one record of payments;
 * this lines it up with the class list, so the learners nobody has paid for can be seen too.
 */
export type Writer = { name: string; on: string };
export type Payment = {
  /** The row on the learner list. Null for a payment made on the portal. */ uid: string | null;
  /** Paid with the school fees, so there is no receipt. */ withFees: boolean; /** Paid online, straight to Rillcod. */ online: boolean;
  receipt: string; date: string; /** Null where the person looking may not see a family's amount. */ amount: number | null; photo: string | null;
  /** The name on the receipt, when it is not how the class writes it. */ written: string | null;
  /** The same receipt number somewhere else, in words. */ again: string | null;
  /** Who wrote it down, and when. */ by: Writer | null;
};
export type Payer = { id: string; name: string; grade: string | null; classId: string | null; className: string; fee: number; payments: Payment[]; /** How we can write to the family. Left out for a school. */ reach?: Reach; /** What the family told us and nobody has approved yet. */ claim?: Claim; /** A person stopped reminders to this family. */ quiet?: true; state: 'paid' | 'part' | 'none' | 'free' };
/** A family says it has paid. It counts only once a teacher or the office approves it. */
export type Claim = { uid: string; term: string; learner: string; amount: number; receipt: string; date: string; photo: string | null; on: string; /** Looked at, and not matched. */ no?: Writer };
export const asksUs = (p: Payer) => !!p.claim && !p.claim.no;
/** Nobody is reminded while what they sent is waiting for us. */
export const owes = (p: Payer) => (p.state === 'none' || p.state === 'part') && !asksUs(p) && !p.quiet;
export type Reach = { email: boolean; phone: boolean; /** The parent's number and name, for our own staff only. */ tel: string | null; parent: string | null; /** The last day this family was reminded, each way. */ last: { email: string | null; whatsapp: string | null } };
export const lastReminded = (reach: Reach | undefined) => [reach?.last.email, reach?.last.whatsapp].filter(Boolean).sort().at(-1) ?? null;
export type Handed = { uid: string; term: string; date: string; amount: number; note: string; by?: Writer };
export type NotInClass = { uid: string; name: string; classLabel: string; payment: Payment; maybe: { id: string; name: string; className: string } | null };
export type Member = { id: string; name: string; grade: string | null; classId: string | null; className: string };
/** receipt: a family pays and has a receipt. school: our fee is inside the school fees, so the school says who paid. */
export type HowPaid = 'receipt' | 'school';
export type PriceTerms = { how: HowPaid; fee: number; classPrices: Record<string, string>; /** A price agreed for one learner. 0 means the learner does not pay. */ people: Record<string, number>; /** Kept by the school for its facilities, for each learner, before sharing. */ keep: number; /** Rillcod's part of what is left. */ pct: number; /** Families may pay by card or transfer on their own page. */ online: boolean };
export type ListRow = ManualSheetEntry & { photo?: string; /** Learners a person said this is not. */ apart?: string[]; by?: Writer };
export type WhoPaid = { classes: Array<{ id: string | null; name: string; people: Payer[] }>; notInClass: NotInClass[] };

const receiptKey = (r: string | null | undefined) => String(r ?? '').trim().toLowerCase().replace(/^0+(?=\d)/, '');

/** Sure only when every word agrees and no other learner fits; anything less is a question for a person. */
export function whoIsIt(row: Pick<ListRow, 'full_name' | 'student_id' | 'apart'>, members: readonly Member[]): { member: Member | null; maybe: Member | null } {
  const known = row.student_id ? members.find((m) => m.id === row.student_id) : null;
  if (known) return { member: known, maybe: null };
  const found = rankLearners(row.full_name, members.filter((m) => !row.apart?.includes(m.id)).map((m) => ({ ...m, full_name: m.name })), { limit: 5 }).filter((m) => m.level !== 'maybe');
  const sure = found.filter((m) => m.level === 'sure'), same = found.filter((m) => m.sameWords);
  const only = sure.length === 1 ? sure[0] : same.length === 1 ? same[0] : null;
  return { member: only ? members.find((m) => m.id === only.learner.id)! : null, maybe: only || !found.length ? null : members.find((m) => m.id === found[0].learner.id)! };
}

export function feeFor(terms: PriceTerms, label: string | null | undefined): number {
  const cls = normalizeCollectionClass(label ?? '');
  return Number(terms.classPrices[cls] || terms.classPrices[extractParentGrade(cls)] || terms.fee) || 0;
}

export function lineUp(input: {
  members: readonly Member[]; rows: readonly ListRow[]; terms: PriceTerms;
  /** Paid on the portal this term, by learner. */ portal?: ReadonlyArray<{ id: string; receipt: string; date: string; amount: number }>;
  /** Every other list of the school, to notice a receipt used twice. */ elsewhere?: ReadonlyArray<{ label: string; rows: readonly ListRow[] }>;
  hideFamilyAmounts?: boolean;
  reach?: ReadonlyMap<string, Reach>;
  claims?: readonly Claim[];
  quiet?: readonly string[];
}): WhoPaid {
  const { members, rows, terms } = input;
  const again = (row: ListRow): string | null => {
    const key = receiptKey(row.receipt_no);
    if (!key) return null;
    const here = rows.find((r) => r.uid !== row.uid && receiptKey(r.receipt_no) === key);
    if (here) return `also on ${here.full_name}`;
    const other = input.elsewhere?.find((list) => list.rows.some((r) => receiptKey(r.receipt_no) === key));
    return other ? `also in ${other.label}` : null;
  };
  const payments = new Map<string, Payment[]>();
  const notInClass: NotInClass[] = [];
  for (const row of rows) {
    if (!row.full_name?.trim()) continue;
    const { member, maybe } = whoIsIt(row, members);
    const payment: Payment = { uid: row.uid, withFees: row.via === 'school', online: row.via === 'online', receipt: (row.receipt_no ?? '').trim(), date: row.payment_date ?? '', amount: Number(row.amount) || 0, photo: row.photo ?? null, written: member && member.name.trim().toLowerCase() !== row.full_name.trim().toLowerCase() ? row.full_name.trim() : null, again: again(row), by: row.by ?? null };
    if (member) payments.set(member.id, [...(payments.get(member.id) ?? []), payment]);
    else notInClass.push({ uid: row.uid, name: row.full_name.trim(), classLabel: normalizeCollectionClass(row.class_label) || '', payment, maybe: maybe && { id: maybe.id, name: maybe.name, className: maybe.className } });
  }
  for (const p of input.portal ?? []) {
    const had = payments.get(p.id) ?? [];
    if (had.some((x) => x.receipt && receiptKey(x.receipt) === receiptKey(p.receipt))) continue;
    payments.set(p.id, [...had, { uid: null, withFees: false, online: true, receipt: p.receipt, date: p.date, amount: input.hideFamilyAmounts ? null : p.amount, photo: null, written: null, again: null, by: null }]);
  }
  const classes = new Map<string, WhoPaid['classes'][number]>();
  for (const m of members) {
    const mine = payments.get(m.id) ?? [];
    const own = terms.people[m.id];
    const fee = own ?? feeFor(terms, m.grade || m.className);
    const hidden = mine.some((p) => p.amount == null), total = mine.reduce((n, p) => n + (p.amount ?? 0), 0);
    const state: Payer['state'] = !mine.length || (!hidden && total <= 0) ? (own === 0 ? 'free' : 'none') : !hidden && fee > 0 && total < fee ? 'part' : 'paid';
    const key = m.classId ?? m.className;
    const at = classes.get(key) ?? { id: m.classId, name: m.className || 'No class yet', people: [] };
    const reach = input.reach?.get(m.id);
    // Approving writes the payment under the same id, so the question goes away, and comes back if that is undone.
    const claim = state === 'paid' ? undefined : input.claims?.find((c) => c.learner === m.id && !mine.some((p) => p.uid === c.uid));
    at.people.push({ ...m, fee, payments: mine, state, ...(reach && { reach }), ...(claim && { claim }), ...(input.quiet?.includes(m.id) && { quiet: true as const }) });
    classes.set(key, at);
  }
  const rank = (name: string) => ['primary', 'junior_secondary', 'senior_secondary'].indexOf(classifyBillingSection(name));
  return {
    classes: [...classes.values()].map((c) => ({ ...c, people: c.people.sort((a, b) => a.name.localeCompare(b.name)) })).sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, undefined, { numeric: true })),
    notInClass,
  };
}

/** Money received, shared the way the settlement papers share it: facilities first, then the percentage. */
export function share(payments: ReadonlyArray<number>, terms: PriceTerms): { payers: number; received: number; facilities: number; rillcod: number; school: number } {
  const paid = payments.filter((n) => n > 0);
  const received = paid.reduce((a, b) => a + b, 0);
  const facilities = Math.min(received, paid.reduce((n, amount) => n + Math.min(amount, terms.keep), 0));
  const rillcod = Math.round(((received - facilities) * Math.min(100, Math.max(0, terms.pct))) / 100);
  return { payers: paid.length, received, facilities, rillcod, school: received - rillcod };
}

export const listName = (year: string, term: string) => `${['First', 'Second', 'Third'][Number(term) - 1]} Term ${year}/${Number(year) + 1}`;
export type WhoPaidData = WhoPaid & {
  schoolId: string; schoolName: string; term: { key: string; label: string; current: boolean };
  /** Every term with payments, and this one. */ choices: Array<{ key: string; label: string; payments: number; amount: number }>;
  terms: PriceTerms; /** Where the price and the percentage came from. */ termsFrom: 'saved' | 'settlement' | 'invoice' | 'agreed' | 'usual';
  /** May write payments here: our own staff, or the school when families pay it. */ mayRecord: boolean;
  /** Weekly emails are on for this term. */ auto: AutoRemind | null;
  /** What reached Rillcod for this term. */ sent: { list: Handed[]; /** Paid on the school's invoices. */ invoices: number };
};

/** Every number at the top of the page and on the paper, from one place. */
export function totals(data: Pick<WhoPaidData, 'classes' | 'notInClass' | 'terms' | 'sent'>) {
  const people = data.classes.flatMap((c) => c.people);
  const all = [...people.flatMap((p) => p.payments), ...data.notInClass.map((n) => n.payment)];
  const direct = all.filter((p) => p.uid === null).reduce((n, p) => n + (p.amount ?? 0), 0);
  const money = share(all.filter((p) => p.uid !== null).map((p) => p.amount ?? 0), data.terms);
  // Paid online means the whole amount is with us already, the school's part too.
  const online = all.filter((p) => p.uid !== null && p.online).reduce((n, p) => n + (p.amount ?? 0), 0);
  const sent = online + data.sent.invoices + data.sent.list.reduce((n, h) => n + h.amount, 0);
  const paid = people.filter((p) => p.state === 'paid').length, part = people.filter((p) => p.state === 'part').length, free = people.filter((p) => p.state === 'free').length;
  const toCome = people.reduce((n, p) => n + (p.state === 'none' || p.state === 'part' ? Math.max(0, p.fee - p.payments.reduce((a, x) => a + (x.amount ?? 0), 0)) : 0), 0);
  return { ...money, learners: people.length, paid, part, free, none: people.length - paid - part - free, toCome, direct, online, sent, withSchool: Math.max(0, money.rillcod - sent), extra: Math.max(0, sent - money.rillcod) };
}

/** One school in the office's watch list. */
export type Watched = {
  id: string; name: string; paid: number; part: number; payers: number; received: number; withSchool: number; priced: boolean; checked: boolean;
  /** Names on receipts that match nobody in a class for certain. */ names: number; /** Paper receipts with no photo. */ noPhoto: number; twice: number; /** Families who say they paid, waiting for a yes or no. */ asks: number; /** Weekly emails are on, and who turned them on. */ weekly: Writer | true | null; last: Writer | null;
};
export function watched(data: WhoPaidData): Watched {
  const t = totals(data);
  const all = [...data.classes.flatMap((c) => c.people.flatMap((p) => p.payments)), ...data.notInClass.map((n) => n.payment)].filter((p) => p.uid);
  const last = [...all.flatMap((p) => p.by ?? []), ...data.sent.list.flatMap((h) => h.by ?? [])].sort((a, b) => a.on.localeCompare(b.on)).at(-1) ?? null;
  return {
    id: data.schoolId, name: data.schoolName, paid: t.paid, part: t.part, payers: t.learners - t.free, received: t.received + t.direct, withSchool: t.withSchool,
    priced: data.terms.fee > 0 || Object.keys(data.terms.classPrices).length > 0, checked: data.termsFrom === 'saved',
    names: data.notInClass.length, noPhoto: all.filter((p) => !p.withFees && !p.online && !p.photo).length, twice: all.filter((p) => p.again).length, last,
    asks: data.classes.flatMap((c) => c.people).filter(asksUs).length, weekly: data.auto ? data.auto.by ?? true : null,
  };
}

/** A soft reminder. It never says a family owes money: the payment may be with the school and not yet written down. */
export function reminderWords(input: { how: HowPaid; term: string; school: string }): string {
  return input.how === 'school'
    ? `We are updating our ${input.term} list for {child} at ${input.school}. We have not yet seen {child}'s Rillcod class fee. If you paid it with the school fees, please let the school office or us know and we will update it. If not, you can pay at the school whenever you are ready. Thank you for letting {child} learn with us.`
    : `We are updating our ${input.term} list for {child} at ${input.school}. We have not yet seen a receipt for {child}'s Rillcod class fee. If you have paid, please send us a photo of the receipt and we will update it. If not, you can pay whenever you are ready. Thank you for letting {child} learn with us.`;
}
/** Emails that go by themselves each week to families with no payment, for one term. */
export type AutoRemind = { term: string; words: string; /** With the family's own page to pay or send a receipt. */ link?: boolean; by?: Writer };
export const MOST_REMINDERS = 4;
/** 2348031234567 as people here write it: 0803 123 4567. */
export const sayPhone = (tel: string) => { const n = tel.replace(/^234(?=\d{10}$)/, '0'); return /^0\d{10}$/.test(n) ? `${n.slice(0, 4)} ${n.slice(4, 7)} ${n.slice(7)}` : `+${tel}`; };
/** Days before the same family can be reminded again. */
export const REMIND_GAP = 7;
export const mayRemind = (reach: Reach | undefined, by: 'email' | 'whatsapp', today: string) => {
  if (!reach || !(by === 'email' ? reach.email : reach.phone)) return false;
  const last = reach.last[by];
  return !last || (Date.parse(today) - Date.parse(last)) / 86_400_000 >= REMIND_GAP;
};
