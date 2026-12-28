import { standingsById } from '@/lib/academic/standing';
import { loadResolvedBillingRate } from '@/lib/billing/docs-data';
import { isClosedClass } from '@/lib/classes/naming';
import { termOfDate } from '@/lib/finance/extract-finance-rows';
import { billTerm } from '@/lib/finance/invoice-term';
import { extractSchoolTermFromMetadata } from '@/lib/finance/school-term';
import { listWorkspaceRecords, type WorkspaceRecordDto } from '@/lib/finance/workspace-store';
import { learnersInTerm } from '@/lib/school/in-term';
import { allRows } from '@/lib/supabase/fetch-all-rows';
import { schoolRiver } from './load-river';
import { loadReach } from './reach';
import { docReceipts, lineUp, listName, type AutoRemind, type Claim, type Handed, type HowPaid, type ListRow, type Member, type PriceTerms, type Room, type WhoPaidData } from './who-paid';

const USUAL_PCT = 70;
const number = (v: unknown) => Math.max(0, parseFloat(String(v ?? '').replace(/,/g, '')) || 0);

type Bill = { amount: unknown; metadata: any };
/** The price each learner was billed at on a school's last invoice. */
function lastBill(invoices: readonly Bill[]): { fee: number; pct: number } | null {
  for (const i of invoices) {
    const learners = number(i.metadata?.student_count), pct = number(i.metadata?.commission_rate);
    if (learners && pct) return { fee: Math.round(number(i.amount) / learners / (pct / 100)), pct };
  }
  return null;
}

/** What was saved here first, then the settlement papers, then the last invoice, then the signed agreement. */
export function priceTerms(records: readonly WorkspaceRecordDto[], agreedPct: number | null, invoices: readonly Bill[] = []): { terms: PriceTerms; from: WhoPaidData['termsFrom'] } {
  const live = records.filter((r) => !r.deleted && r.payload && typeof r.payload === 'object');
  const saved = (live.find((r) => r.kind === 'sbs_pricing')?.payload ?? {}) as Record<string, any>;
  const papers = live.filter((r) => r.kind === 'settlement_config' || r.kind === 'settlement_template').sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''))).map((r) => r.payload as Record<string, any>).find((p) => p.rillcodPct != null && p.rillcodPct !== '');
  const bill = lastBill(invoices);
  const receipts = live.some((r) => r.kind === 'sbs_register' && Array.isArray(r.payload) && (r.payload as ListRow[]).some((x) => x.receipt_no?.trim()));
  const how: HowPaid = saved.how === 'school' || saved.how === 'receipt' ? saved.how : receipts ? 'receipt' : 'school';
  const same = {
    online: saved.online === true, how, fee: number(saved.unitPrice) || number(papers?.grossPerPupil) || bill?.fee || 0,
    classPrices: saved.classPrices && typeof saved.classPrices === 'object' ? saved.classPrices : {}, people: saved.people && typeof saved.people === 'object' ? saved.people : {},
  };
  // `keep` is only there once somebody saved the price here, so an old default percentage is never believed.
  if (saved.keep != null) return { terms: { ...same, keep: number(saved.keep), pct: number(saved.rillcodPct ?? USUAL_PCT) }, from: 'saved' };
  if (papers) return { terms: { ...same, keep: papers.enableDeduction === false ? 0 : number(papers.facilitiesPerPupil), pct: number(papers.rillcodPct) }, from: 'settlement' };
  if (agreedPct == null && bill) return { terms: { ...same, keep: 0, pct: bill.pct }, from: 'invoice' };
  return { terms: { ...same, keep: 0, pct: agreedPct ?? USUAL_PCT }, from: agreedPct == null ? 'usual' : 'agreed' };
}

export async function loadWhoPaid(db: any, schoolId: string, options: { wanted?: string | null; role: string; /** Whose own classes to point out. */ me?: string; /** Only the numbers: families' contacts are left out. */ light?: boolean }): Promise<WhoPaidData | null> {
  const [school, records, termRows, rate, bills] = await Promise.all([
    db.from('schools').select('id, name').eq('id', schoolId).maybeSingle(),
    listWorkspaceRecords(db, schoolId),
    allRows<any>(db.from('academic_terms').select('id, academic_year, term_number, is_current')),
    loadResolvedBillingRate(schoolId).catch(() => null),
    allRows<any>(db.from('invoices').select('id, invoice_number, school_id, portal_user_id, amount, original_amount, amount_paid, amount_remaining, status, items, metadata, created_at').eq('school_id', schoolId).is('portal_user_id', null).order('created_at', { ascending: false })),
  ]);
  const broken = school.error ?? termRows.error ?? bills.error;
  if (broken) throw new Error(broken.message);
  if (!school.data) return null;
  type Term = { id: string; key: string; current: boolean };
  const lists = records.filter((r) => r.kind === 'sbs_register' && !r.deleted && Array.isArray(r.payload)).map((r) => ({ key: `${r.academicYear}-${r.termNumber}`, label: listName(r.academicYear!, r.termNumber!), rows: r.payload as ListRow[] })).filter((l) => l.rows.length);
  const known: Term[] = (termRows.data ?? []).map((t: any) => ({ id: t.id as string, key: `${String(t.academic_year).slice(0, 4)}-${t.term_number}`, current: Boolean(t.is_current) }));
  const now = known.find((t) => t.current)?.key ?? '';
  // Always this term. An older one opens only when a person chooses it, so its money is never read as today's.
  const { wanted } = options;
  const key = wanted && (wanted === now || known.some((t) => t.key === wanted)) ? wanted : now;
  if (!key) return null;
  const [year, termNo] = key.split('-');
  const termId = known.find((t) => t.key === key)?.id ?? null;

  let members: Member[] = [];
  const { data: ours, error: noClasses } = await allRows<any>(db.from('classes').select('id, name, status, teacher_id, portal_users!classes_teacher_id_fkey(full_name)').eq('school_id', schoolId));
  if (noClasses) throw new Error(noClasses.message);
  const rooms = new Map<string, Room>((ours ?? []).map((c: any) => [c.id, { teacher: c.portal_users?.full_name?.trim() ?? '', mine: !!options.me && c.teacher_id === options.me }]));
  const people = await allRows<any>(db.from('portal_users').select('id, full_name, grade, section_class, class_id').eq('role', 'student').eq('school_id', schoolId).eq('is_active', true).not('is_deleted', 'is', true));
  if (people.error) throw new Error(people.error.message);
  if (key === now) {
    const open = new Map<string, string>((ours ?? []).filter((c: any) => !isClosedClass(c)).map((c: any) => [c.id, c.name]));
    const standing = await standingsById(db, (people.data ?? []).map((p: any) => p.id));
    members = (people.data ?? []).filter((p: any) => standing.get(p.id) !== 'withdrawn').map((p: any) => ({ ...(standing.get(p.id) !== 'confirmed_current' && { unchecked: true as const }), id: p.id, name: p.full_name?.trim() || 'No name', grade: p.grade ?? null, classId: open.has(p.class_id) ? p.class_id : null, className: open.get(p.class_id) ?? '' }));
  } else {
    const then = termId ? await learnersInTerm(db, schoolId, termId) : new Map();
    members = [...then].map(([id, m]) => ({ id, name: m.name, grade: m.grade, classId: m.classId, className: m.className }));
    // The register then may have missed a learner who paid. They show only if that term has a payment of theirs.
    members.push(...(people.data ?? []).filter((p: any) => !then.has(p.id)).map((p: any) => ({ id: p.id, name: p.full_name?.trim() || 'No name', grade: null, classId: null, className: 'Paid, but not on the class list then', unchecked: true as const })));
  }

  const { data: receipts, error } = await allRows<any>(db.from('receipts').select('id, receipt_number, amount, student_id, issued_at, transaction_id').eq('school_id', schoolId).not('student_id', 'is', null));
  if (error) throw new Error(error.message);
  // A class fee paid online is on the list already, in the term it was paid for.
  const listed = new Set(lists.flatMap((l) => l.rows).filter((r) => r.via === 'online').map((r) => r.uid));
  const portal = (receipts ?? []).filter((r: any) => !listed.has(`online-${r.transaction_id}`)).flatMap((r: any) => { const date = String(r.issued_at ?? '').slice(0, 10), at = date ? termOfDate(date) : null; return at && at.year === year && at.term === termNo ? [{ id: r.student_id, receipt: r.receipt_number ?? '', date, amount: Number(r.amount) || 0 }] : []; });

  const invoices = (bills.data ?? []).filter((i: any) => !/cancel|void/i.test(i.status ?? ''));
  const river = schoolRiver(records, bills.data ?? [], rate?.source === 'agreed_terms' ? rate.rate : null);
  const { terms, from } = priceTerms(records, rate?.source === 'agreed_terms' ? rate.rate : null, invoices);
  const choices = [...new Set([now, key, ...lists.map((l) => l.key), ...river.bends.map((b) => b.term)])].filter((k) => k <= now || k === key).filter(Boolean).sort().reverse().map((k) => { const list = lists.find((l) => l.key === k); const [y, t] = k.split('-'); return { key: k, label: listName(y, t), payments: list?.rows.length ?? 0, amount: list?.rows.reduce((n, r) => n + (Number(r.amount) || 0), 0) ?? 0 }; });
  const pricing = records.find((r) => r.kind === 'sbs_pricing' && !r.deleted)?.payload as { handed?: Handed[]; remind?: AutoRemind | null; claims?: Claim[]; quiet?: string[] } | undefined;
  const staff = options.role === 'admin' || options.role === 'teacher';
  const reach = staff && !options.light ? await loadReach(db, members.map((m) => m.id)) : undefined;
  const bend = river.bends.find((b) => b.term === key && b.invoices.length) ?? null;
  const docs = docReceipts(records.find((r) => r.kind === 'manual_receipts' && !r.deleted && `${r.academicYear}-${r.termNumber}` === key)?.payload, terms.fee);
  const lined = lineUp({ docs, bend: bend ?? undefined, rooms, members, rows: lists.find((l) => l.key === key)?.rows ?? [], terms, portal, elsewhere: lists.filter((l) => l.key !== key), hideFamilyAmounts: options.role === 'school', reach, claims: options.role === 'school' ? [] : (Array.isArray(pricing?.claims) ? pricing.claims : []).filter((c) => c.term === key), quiet: Array.isArray(pricing?.quiet) ? pricing.quiet : [] });
  return {
    ...lined, bend, river: options.role === 'admin' || options.role === 'school' ? river : null,
    waiting: key === now ? lined.waiting : [],
    schoolId, schoolName: school.data.name, term: { key, label: listName(year, termNo), current: key === now }, choices, terms, termsFrom: from, mayRecord: staff || terms.how === 'school',
    auto: staff && pricing?.remind?.term === key ? pricing.remind : null,
    sent: {
      list: (Array.isArray(pricing?.handed) ? pricing.handed : []).filter((h) => h.term === key),
      invoices: invoices.filter((i: any) => { const t = extractSchoolTermFromMetadata(i.metadata); return (t ? `${t.academicYear}-${t.termNumber}` : billTerm(i)) === key; }).reduce((n: number, i: any) => n + number(i.amount_paid), 0),
    },
  };
}
