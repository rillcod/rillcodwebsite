import { classifyBillingSection, collectionGradeRank, extractParentGrade, normalizeCollectionClass } from '@/lib/billing/class-grouping';
import type { ManualSheetEntry } from '@/lib/billing/statement-html';
import { isCovered, type Bend, type River } from './school-river';
import { rankLearners, sharedNames } from '@/lib/students/learner-match';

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
  /** Written beside the learner in the billing document. */ inDoc?: true;
  /** The billing document gives this learner another receipt number. */ docSays?: string;
};
/** A receipt number written beside a learner in the billing document. */
export type DocReceipt = { id: string; receipt: string; date: string; amount: number };
export type Payer = { id: string; name: string; grade: string | null; classId: string | null; className: string; fee: number; payments: Payment[]; /** How we can write to the family. Left out for a school. */ reach?: Reach; /** What the family told us and nobody has approved yet. */ claim?: Claim; /** A person stopped reminders to this family. */ quiet?: true; /** A receipt this term gives a higher class than ours. */ newGrade?: string; /** Paid for by the school's own invoice. */ bySchool?: string; state: 'paid' | 'part' | 'none' | 'free' };
/** A family says it has paid. It counts only once a teacher or the office approves it. */
export type Claim = { uid: string; term: string; learner: string; amount: number; receipt: string; date: string; photo: string | null; on: string; /** Looked at, and not matched. */ no?: Writer };
export const asksUs = (p: Payer) => !!p.claim && !p.claim.no;
/** Nobody is reminded while what they sent is waiting for us. */
export const owes = (p: Payer) => (p.state === 'none' || p.state === 'part') && !asksUs(p) && !p.quiet;
export type Reach = { email: boolean; phone: boolean; /** The parent's number and name, for our own staff only. */ tel: string | null; parent: string | null; /** The last day this family was reminded, each way. */ last: { email: string | null; whatsapp: string | null } };
export const lastReminded = (reach: Reach | undefined) => [reach?.last.email, reach?.last.whatsapp].filter(Boolean).sort().at(-1) ?? null;
export type Handed = { uid: string; term: string; date: string; amount: number; note: string; by?: Writer };
export type NotInClass = { uid: string; name: string; classLabel: string; payment: Payment; maybe: { id: string; name: string; className: string } | null };
export type Member = { id: string; name: string; grade: string | null; classId: string | null; className: string; /** On last session's list, and nobody has said they are back. */ unchecked?: true };
/** Whose class it is. */
export type Room = { teacher: string; mine: boolean };
/** receipt: a family pays and has a receipt. school: our fee is inside the school fees, so the school says who paid. */
export type HowPaid = 'receipt' | 'school';
export type PriceTerms = { how: HowPaid; fee: number; classPrices: Record<string, string>; /** A price agreed for one learner. 0 means the learner does not pay. */ people: Record<string, number>; /** Kept by the school for its facilities, for each learner, before sharing. */ keep: number; /** Rillcod's part of what is left. */ pct: number; /** Families may pay by card or transfer on their own page. */ online: boolean };
export type ListRow = ManualSheetEntry & { photo?: string; /** Learners a person said this is not. */ apart?: string[]; by?: Writer; /** Its number came from the billing document, so a change there changes it here. */ doc?: true };
export type WhoPaid = { classes: Array<{ id: string | null; name: string; people: Payer[]; teacher?: string; mine?: boolean }>; notInClass: NotInClass[];
  /** On last session's list, not checked for this term and not paid. They are never counted or reminded. */ waiting: Payer[] };
/** Every learner on the page, counted or not. */
export const allPayers = (data: Pick<WhoPaid, 'classes' | 'waiting'>) => [...data.classes.flatMap((c) => c.people), ...data.waiting];

const isClass = (grade: string) => /^(Pre-Nursery|(KG|Nursery|Basic|JSS|SS) \d)/.test(grade);
/** Lowest class first, then by name. */
const byGrade = (a: Pick<Payer, 'grade' | 'name'>, b: Pick<Payer, 'grade' | 'name'>) => (a.grade ? collectionGradeRank(a.grade) : 999) - (b.grade ? collectionGradeRank(b.grade) : 999) || a.name.localeCompare(b.name);
const receiptKey = (r: string | null | undefined) => String(r ?? '').trim().toLowerCase().replace(/^0+(?=\d)/, '');

/** Sure only when every word agrees and no other learner fits; anything less is a question for a person. */
export function whoIsIt(row: Pick<ListRow, 'full_name' | 'student_id' | 'apart'>, members: readonly Member[]): { member: Member | null; maybe: Member | null } {
  const known = row.student_id ? members.find((m) => m.id === row.student_id) : null;
  if (known) return { member: known, maybe: null };
  const found = rankLearners(row.full_name, members.filter((m) => !row.apart?.includes(m.id)).map((m) => ({ ...m, full_name: m.name })), { limit: 5 }).filter((m) => m.level !== 'maybe');
  const sure = found.filter((m) => m.level === 'sure'), same = found.filter((m) => m.sameWords);
  const only = sure.length === 1 ? sure[0] : same.length === 1 ? same[0] : null;
  if (only || found.length) return { member: only ? members.find((m) => m.id === only.learner.id)! : null, maybe: only ? null : members.find((m) => m.id === found[0].learner.id)! };
  // A name copied badly from a receipt is asked about, never decided: this is money.
  const near = members.filter((m) => !row.apart?.includes(m.id) && sharedNames(row.full_name, m.name) >= 2);
  return { member: null, maybe: near.length === 1 ? near[0] : null };
}

/**
 * The payment list and the billing document are read together, so a receipt written in one is seen in the other.
 * The number written beside a learner says whose receipt it is, when the names agree. A price with no receipt is not a payment.
 */
export function withDocs(rows: readonly ListRow[], docs: readonly DocReceipt[], members: readonly Member[]): ListRow[] {
  const out = rows.map((r) => ({ ...r }));
  for (const doc of docs) {
    const learner = members.find((m) => m.id === doc.id), key = receiptKey(doc.receipt);
    if (!learner || !key) continue;
    const same = out.find((r) => receiptKey(r.receipt_no) === key);
    if (same) { if (!same.student_id && !same.apart?.includes(doc.id) && sharedNames(same.full_name, learner.name) >= 1) same.student_id = doc.id; continue; }
    if (out.some((r) => r.student_id === doc.id || (!r.student_id && whoIsIt(r, members).member?.id === doc.id))) continue;
    out.push({ uid: `doc-${doc.id}`, student_id: doc.id, full_name: learner.name, class_label: learner.grade ?? '', amount: doc.amount, receipt_no: doc.receipt, payment_date: doc.date, on_system: true });
  }
  return out;
}
/**
 * A receipt number typed beside a learner in the billing document goes into the same list the SBS sheet and this page use.
 * What a person wrote in the list is never changed. A number taken out of the document leaves the list again.
 */
export function docsIntoList(rows: readonly ListRow[], docs: readonly DocReceipt[], learners: ReadonlyMap<string, { name: string; classLabel: string }>): ListRow[] {
  const said = new Map(docs.filter((d) => receiptKey(d.receipt) && learners.has(d.id)).map((d) => [d.id, d]));
  const out: ListRow[] = [];
  for (const row of rows) {
    if (!row.doc || row.by) { out.push(row); continue; }
    const doc = said.get(row.student_id ?? '');
    if (doc) out.push({ ...row, receipt_no: doc.receipt, payment_date: doc.date || row.payment_date, amount: doc.amount || row.amount });
    else if (row.uid !== `doc-${row.student_id}`) { const { doc: _, ...kept } = row; out.push({ ...kept, receipt_no: '' }); }
  }
  for (const doc of said.values()) {
    if (out.some((r) => receiptKey(r.receipt_no) === receiptKey(doc.receipt)) || out.some((r) => r.student_id === doc.id && r.receipt_no.trim())) continue;
    const blank = out.findIndex((r) => r.student_id === doc.id && !r.receipt_no.trim() && r.via !== 'school' && !r.photo);
    if (blank >= 0) { out[blank] = { ...out[blank], receipt_no: doc.receipt, payment_date: out[blank].payment_date || doc.date, amount: Number(out[blank].amount) || doc.amount, doc: true }; continue; }
    const one = learners.get(doc.id)!;
    out.push({ uid: `doc-${doc.id}`, student_id: doc.id, full_name: one.name, class_label: one.classLabel || '—', amount: doc.amount, receipt_no: doc.receipt, payment_date: doc.date, on_system: true, doc: true });
  }
  return out;
}
/** The receipts written in a billing document. Every learner there has a price, but only a receipt number is a payment. */
export function docReceipts(papers: unknown, fee: number): DocReceipt[] {
  return Object.entries((papers && typeof papers === 'object' && !Array.isArray(papers) ? papers : {}) as Record<string, { receiptNo?: string; datePaid?: string; amount?: string }>).flatMap(([id, d]) => (String(d?.receiptNo ?? '').trim() ? [{ id, receipt: String(d.receiptNo).trim(), date: /^\d{4}-\d{2}-\d{2}$/.test(d.datePaid ?? '') ? d.datePaid! : '', amount: parseFloat(String(d.amount ?? '').replace(/[^\d.]/g, '')) || fee }] : []));
}
/** How sure we are of a payment, in a few words. */
export function proofOf(p: Payment): string {
  if (p.online) return 'Paid online';
  if (p.docSays) return `Billing document says ${p.docSays}`;
  if (p.photo) return p.inDoc ? 'Photo and billing document' : 'Receipt photo';
  if (p.inDoc) return 'Billing document';
  return p.withFees ? 'Said by the school' : 'Number only, no photo';
}
/** A parent may send only the photo. The teacher then reads it and fills the rest. */
export const claimIsFull = (c: Claim) => c.amount > 0 && (!!c.receipt || !!c.photo);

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
  /** By class. */ rooms?: ReadonlyMap<string, Room>;
  /** The school's invoice for this term. */ bend?: Bend;
  /** The receipts of the billing document, for the same term. */ docs?: readonly DocReceipt[];
}): WhoPaid {
  const { members, terms } = input;
  const rows = withDocs(input.rows, input.docs ?? [], members), docOf = new Map((input.docs ?? []).map((d) => [d.id, d]));
  const again = (row: ListRow): string | null => {
    const key = receiptKey(row.receipt_no);
    if (!key) return null;
    const here = rows.find((r) => r.uid !== row.uid && receiptKey(r.receipt_no) === key);
    if (here) return `also on ${here.full_name}`;
    const other = input.elsewhere?.find((list) => list.rows.some((r) => receiptKey(r.receipt_no) === key));
    return other ? `also in ${other.label}` : null;
  };
  const payments = new Map<string, Payment[]>();
  const notInClass: NotInClass[] = [], saidClass = new Map<string, string>(), waiting: Payer[] = [];
  for (const row of rows) {
    if (!row.full_name?.trim()) continue;
    const { member, maybe } = whoIsIt(row, members);
    const payment: Payment = { uid: row.uid, withFees: row.via === 'school', online: row.via === 'online', receipt: (row.receipt_no ?? '').trim(), date: row.payment_date ?? '', amount: Number(row.amount) || 0, photo: row.photo ?? null, written: member && member.name.trim().toLowerCase() !== row.full_name.trim().toLowerCase() ? row.full_name.trim() : null, again: again(row), by: row.by ?? null };
    const doc = member && docOf.get(member.id);
    if (doc && receiptKey(doc.receipt) === receiptKey(row.receipt_no)) payment.inDoc = true;
    else if (doc && payment.receipt && !rows.some((r) => receiptKey(r.receipt_no) === receiptKey(doc.receipt))) payment.docSays = doc.receipt;
    if (member) {
      payments.set(member.id, [...(payments.get(member.id) ?? []), payment]);
      const said = extractParentGrade(row.class_label);
      const had = saidClass.get(member.id);
      if (isClass(said) && (!had || collectionGradeRank(said) > collectionGradeRank(had))) saidClass.set(member.id, said);
    }
    else notInClass.push({ uid: row.uid, name: row.full_name.trim(), classLabel: normalizeCollectionClass(row.class_label) || '', payment, maybe: maybe && { id: maybe.id, name: maybe.name, className: maybe.className } });
  }
  for (const p of input.portal ?? []) {
    const had = payments.get(p.id) ?? [];
    if (had.some((x) => x.receipt && receiptKey(x.receipt) === receiptKey(p.receipt))) continue;
    payments.set(p.id, [...had, { uid: null, withFees: false, online: true, receipt: p.receipt, date: p.date, amount: input.hideFamilyAmounts ? null : p.amount, photo: null, written: null, again: null, by: null }]);
  }
  const classes = new Map<string, WhoPaid['classes'][number]>();
  // An invoice paid in full pays for everyone, unless it was for fewer learners than are here. Then a person has to say who.
  const here = members.filter((m) => !m.unchecked || payments.has(m.id)).length;
  const covered = isCovered(input.bend) && (input.bend.seats == null || here <= input.bend.seats) ? input.bend.invoices.map((i) => i.number).filter(Boolean).join(', ') || 'the school' : null;
  for (const m of members) {
    const mine = payments.get(m.id) ?? [];
    const own = terms.people[m.id];
    const fee = own ?? feeFor(terms, m.grade || m.className);
    const hidden = mine.some((p) => p.amount == null), total = mine.reduce((n, p) => n + (p.amount ?? 0), 0);
    const bySchool = covered && !(own === 0 && !mine.length) && !(m.unchecked && !mine.length) ? covered : undefined;
    const state: Payer['state'] = bySchool ? 'paid' : !mine.length || (!hidden && total <= 0) ? (own === 0 ? 'free' : 'none') : !hidden && fee > 0 && total < fee ? 'part' : 'paid';
    const said = saidClass.get(m.id), ours = extractParentGrade(m.grade);
    // Children move up, never down, so an older receipt cannot put a class back.
    const newGrade = said && (!isClass(ours) || collectionGradeRank(said) > collectionGradeRank(ours)) ? said : undefined;
    const key = m.classId ?? m.className;
    const at = classes.get(key) ?? { id: m.classId, name: m.className || 'No class yet', people: [], ...(m.classId ? input.rooms?.get(m.classId) : undefined) };
    const reach = input.reach?.get(m.id);
    // Approving writes the payment under the same id, so the question goes away, and comes back if that is undone.
    const claim = state === 'paid' ? undefined : input.claims?.find((c) => c.learner === m.id && !mine.some((p) => p.uid === c.uid));
    const { unchecked, ...who } = m;
    const one: Payer = { ...who, fee, payments: mine, state, ...(reach && { reach }), ...(claim && { claim }), ...(newGrade && { newGrade }), ...(bySchool && !mine.length && { bySchool }), ...(input.quiet?.includes(m.id) && { quiet: true as const }) };
    // Somebody who paid this term, or says so, is here this term.
    if (unchecked && !mine.length && !claim) { waiting.push(one); continue; }
    at.people.push(one);
    classes.set(key, at);
  }
  const rank = (name: string) => ['primary', 'junior_secondary', 'senior_secondary'].indexOf(classifyBillingSection(name));
  return {
    classes: [...classes.values()].map((c) => ({ ...c, people: c.people.sort(byGrade) })).sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, undefined, { numeric: true })),
    notInClass, waiting: waiting.sort((a, b) => a.className.localeCompare(b.className) || byGrade(a, b)),
  };
}

/** The same page for fewer learners: my classes, one class, or one grade. Every number is then about them only. */
/** A whole part of the school can be chosen as well as one class. */
export const SECTIONS = { primary: 'Primary', secondary: 'Secondary', jss: 'JSS', sss: 'SSS' } as const;
export const gradeWords = (grade: string) => (grade === 'none' ? 'No class given' : SECTIONS[grade as keyof typeof SECTIONS] ?? grade);
function inGrade(label: string | null | undefined, want: string): boolean {
  if (want === 'none') return !label;
  if (!(want in SECTIONS)) return !!label && extractParentGrade(label) === want;
  if (!label) return false;
  const part = classifyBillingSection(label);
  return want === 'primary' ? part === 'primary' : want === 'secondary' ? part !== 'primary' : part === (want === 'jss' ? 'junior_secondary' : 'senior_secondary');
}

export function narrow<T extends WhoPaid>(data: T, want: { mine?: boolean; klass?: string; grade?: string }): T {
  const fits = (p: Payer) => !want.grade || inGrade(p.grade, want.grade);
  const classes = data.classes.filter((c) => (!want.mine || c.mine) && (!want.klass || (c.id ?? c.name) === want.klass)).map((c) => ({ ...c, people: c.people.filter(fits) })).filter((c) => c.people.length);
  const open = new Set(data.classes.filter((c) => c.mine).map((c) => c.id)), here = new Set(classes.flatMap((c) => c.people.map((p) => p.id)));
  return { ...data, classes, waiting: data.waiting.filter((p) => fits(p) && (!want.mine || open.has(p.classId)) && (!want.klass || (p.classId ?? p.className) === want.klass)), notInClass: want.mine || want.klass || want.grade ? data.notInClass.filter((n) => (n.maybe ? here.has(n.maybe.id) : !want.mine && !want.klass && inGrade(n.classLabel, want.grade ?? ''))) : data.notInClass };
}
export const gradesOf = (data: Pick<WhoPaid, 'classes'>) => [...new Set(data.classes.flatMap((c) => c.people.map((p) => (p.grade ? extractParentGrade(p.grade) : 'none'))))].sort((a, b) => (a === 'none' ? 999 : collectionGradeRank(a)) - (b === 'none' ? 999 : collectionGradeRank(b)));

/** What the class filter offers: the parts of the school first when there is more than one, then each class. */
export function gradeChoices(data: Pick<WhoPaid, 'classes'>): Array<{ value: string; name: string }> {
  const grades = gradesOf(data), has = (part: string) => grades.some((g) => g !== 'none' && inGrade(g, part));
  const parts = [...(has('primary') && has('secondary') ? ['primary', 'secondary'] : []), ...(has('jss') && has('sss') ? ['jss', 'sss'] : [])];
  return [...parts, ...grades].map((value) => ({ value, name: gradeWords(value) }));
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
  /** This term on the school's own account, when it has an invoice. */ bend: Bend | null;
  /** Every term of the school, for the office and the school itself. */ river: River | null;
  /** What reached Rillcod for this term. */ sent: { list: Handed[]; /** Paid on the school's invoices. */ invoices: number };
};

/** Every number at the top of the page and on the paper, from one place. */
export function totals(data: Pick<WhoPaidData, 'classes' | 'notInClass' | 'terms' | 'sent'> & { bend?: Bend | null }) {
  const people = data.classes.flatMap((c) => c.people);
  const all = [...people.flatMap((p) => p.payments), ...data.notInClass.map((n) => n.payment)];
  const direct = all.filter((p) => p.uid === null).reduce((n, p) => n + (p.amount ?? 0), 0);
  const money = share(all.filter((p) => p.uid !== null).map((p) => p.amount ?? 0), data.terms);
  // Paid online means the whole amount is with us already, the school's part too.
  const online = all.filter((p) => p.uid !== null && p.online).reduce((n, p) => n + (p.amount ?? 0), 0);
  const sent = online + data.sent.invoices + data.sent.list.reduce((n, h) => n + h.amount, 0);
  const paid = people.filter((p) => p.state === 'paid').length, part = people.filter((p) => p.state === 'part').length, free = people.filter((p) => p.state === 'free').length;
  const toCome = people.reduce((n, p) => n + (p.state === 'none' || p.state === 'part' ? Math.max(0, p.fee - p.payments.reduce((a, x) => a + (x.amount ?? 0), 0)) : 0), 0);
  return { ...money, learners: people.length, paid, part, free, none: people.length - paid - part - free, toCome, direct, online, sent, withSchool: data.bend ? data.bend.left : Math.max(0, money.rillcod - sent), extra: data.bend ? data.bend.spare : Math.max(0, sent - money.rillcod) };
}

/** One school in the office's watch list. */
export type Watched = {
  id: string; name: string; paid: number; part: number; payers: number; received: number; withSchool: number; priced: boolean; checked: boolean;
  /** Names on receipts that match nobody in a class for certain. */ names: number; /** Paper receipts with no photo. */ noPhoto: number; twice: number; /** Families who say they paid, waiting for a yes or no. */ asks: number; /** Weekly emails are on, and who turned them on. */ weekly: Writer | true | null; last: Writer | null;
  /** Names from last session that nobody has checked, so they are not counted. */ unchecked: number;
};
export function watched(data: WhoPaidData): Watched {
  const t = totals(data);
  const all = [...data.classes.flatMap((c) => c.people.flatMap((p) => p.payments)), ...data.notInClass.map((n) => n.payment)].filter((p) => p.uid);
  const last = [...all.flatMap((p) => p.by ?? []), ...data.sent.list.flatMap((h) => h.by ?? [])].sort((a, b) => a.on.localeCompare(b.on)).at(-1) ?? null;
  return {
    id: data.schoolId, name: data.schoolName, paid: t.paid, part: t.part, payers: t.learners - t.free, received: t.received + t.direct, withSchool: t.withSchool,
    priced: data.terms.fee > 0 || Object.keys(data.terms.classPrices).length > 0, checked: data.termsFrom === 'saved',
    names: data.notInClass.length, noPhoto: all.filter((p) => !p.withFees && !p.online && !p.photo).length, twice: all.filter((p) => p.again).length, last,
    asks: data.classes.flatMap((c) => c.people).filter(asksUs).length, weekly: data.auto ? data.auto.by ?? true : null, unchecked: data.waiting.length,
  };
}

/** A soft reminder. It never says a family owes money: the payment may be with the school and not yet written down. */
export function reminderWords(input: { how: HowPaid; term: string; school: string }): string {
  return [
    `This is about {child} in {class}, who is learning with Rillcod at ${input.school} in ${input.term}.`,
    '{fee}',
    input.how === 'school'
      ? 'If you paid it with the school fees, please tell us or the school office and we will update our list.\nIf not, you can pay at the school when you are ready.'
      : 'If you have paid, please send us a photo of the receipt and we will update our list.\nIf not, you can pay when you are ready.',
    'If anything here is not right, just reply to this message. Thank you for letting {child} learn with us.',
  ].join('\n\n');
}
const cash = (n: number) => `₦${Math.round(n).toLocaleString('en-NG')}`;
/** The message as one family reads it: their child, the class, and what we have seen. */
export function sayTo(words: string, one: Pick<Payer, 'name' | 'grade' | 'fee' | 'payments' | 'state'>): string {
  const seen = one.payments.reduce((n, p) => n + (p.amount ?? 0), 0);
  const fee = one.state === 'part' && seen > 0
    ? `Thank you for the ${cash(seen)} we have seen for the class fee. ${cash(Math.max(0, one.fee - seen))} is still to come.`
    : `We have not yet seen a payment for the class fee${one.fee > 0 ? ` of ${cash(one.fee)}` : ''}.`;
  return words.replaceAll(' in {class}', one.grade ? ` in ${one.grade}` : '').replaceAll('{class}', one.grade ?? 'class').replaceAll('{fee}', fee).replaceAll('{child}', one.name);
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
