/**
 * The Weekly check: three numbers a busy owner reads once a week.
 *
 *   how many learners have been paid for this term
 *   how much schools still owe
 *   how many school owners were met this week
 *
 * Everything is worked from invoices, payments and class lists already in the
 * app. The only thing anybody types is an owner they met, because nothing else
 * can know it.
 */
import { extractSchoolTermFromMetadata } from './school-term';
import { invoiceOutstandingAmount, isOpenInvoice, isOverdueInvoice, normalizeInvoiceStatus } from './invoice-state';

export type CheckTargets = {
  /** Learners paid for by the end of the term. */
  learners: number;
  /** Money received during the term. */
  received: number;
  /** School owners met each week. */
  owners: number;
};

/** About a thousand paying learners a term covers staff, transport and running costs. */
export const BREAK_EVEN_TARGETS: CheckTargets = { learners: 1000, received: 8_000_000, owners: 3 };

const PLAN: Record<string, CheckTargets> = {
  '2026/2027:2': { learners: 1000, received: 8_000_000, owners: 3 },
  '2026/2027:3': { learners: 1500, received: 12_000_000, owners: 3 },
  '2027/2028:1': { learners: 2500, received: 20_000_000, owners: 3 },
};

export const termKey = (period: string, term: number | string) => `${period}:${term}`;

export function targetsFor(
  period: string,
  term: number,
  saved: Record<string, Partial<CheckTargets>> | null | undefined,
): CheckTargets {
  const key = termKey(period, term);
  return { ...(PLAN[key] ?? BREAK_EVEN_TARGETS), ...cleanTargets(saved?.[key]) };
}

/** Keep only whole, sensible numbers, whoever wrote them. */
export function cleanTargets(raw: unknown): Partial<CheckTargets> {
  const out: Partial<CheckTargets> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const k of ['learners', 'received', 'owners'] as const) {
    const n = Math.round(Number((raw as Record<string, unknown>)[k]));
    if (Number.isFinite(n) && n > 0 && n <= 1_000_000_000) out[k] = n;
  }
  return out;
}

export type CheckTerm = {
  academic_year: string;
  term_number: number;
  term_label: string;
  start_date: string;
  end_date: string;
};

/** The term being run: the latest one that has started, so a holiday still shows the term just ended. */
export function pickTerm(terms: CheckTerm[], today: string, wanted?: string | null): CheckTerm | null {
  const sorted = [...terms].filter((t) => t.start_date).sort((a, b) => a.start_date.localeCompare(b.start_date));
  const asked = wanted ? sorted.find((t) => termKey(t.academic_year, t.term_number) === wanted) : null;
  return asked ?? sorted.filter((t) => t.start_date <= today).at(-1) ?? sorted[0] ?? null;
}

/** From the first day of the term to the day before the next one starts. */
export function termWindow(terms: CheckTerm[], term: CheckTerm): { from: string; before: string } {
  const next = terms
    .map((t) => t.start_date)
    .filter((d) => d > term.start_date)
    .sort()[0];
  return { from: term.start_date, before: next ?? '9999-12-31' };
}

export type CheckInvoice = {
  id: string;
  school_id: string | null;
  portal_user_id?: string | null;
  stream?: string | null;
  status: string;
  amount: number | string | null;
  original_amount?: number | string | null;
  amount_paid?: number | string | null;
  amount_remaining?: number | string | null;
  due_date?: string | null;
  created_at: string;
  items?: unknown;
  metadata?: unknown;
};

type Item = { quantity?: unknown; total?: unknown; description?: unknown };
const itemsOf = (inv: CheckInvoice): Item[] => (Array.isArray(inv.items) ? (inv.items as Item[]) : []);

/**
 * How many learners a school bill covers.
 *
 * A per-learner bill says so in its lines. A package is one line of one, so it
 * covers the number recorded on the bill, or the school's class lists.
 */
export function billedLearners(inv: CheckInvoice, onClassLists: number): number {
  const lines = itemsOf(inv).filter((i) => Number(i.total) > 0);
  const counted = lines.reduce((n, i) => n + (Number(i.quantity) > 1 ? Number(i.quantity) : 0), 0);
  if (counted > 0) return Math.round(counted);
  const recorded = Number((inv.metadata as { student_count?: unknown } | null)?.student_count) || 0;
  if (recorded > 0) return Math.round(recorded);
  const isPackage = lines.some((i) => /package|all students/i.test(String(i.description ?? '')));
  return isPackage ? onClassLists : lines.length || 1;
}

/** Money taken off a bill because it had already been paid, such as a deposit. */
export function paidEarlier(inv: CheckInvoice): number {
  return itemsOf(inv)
    .filter((i) => Number(i.total) < 0 && /deposit|previous.*pay/i.test(String(i.description ?? '')))
    .reduce((n, i) => n + Math.abs(Number(i.total)), 0);
}

/** Learners the money received so far pays for. Half the bill paid is half the learners. */
export function paidLearners(inv: CheckInvoice, onClassLists: number): number {
  const learners = billedLearners(inv, onClassLists);
  if (normalizeInvoiceStatus(inv.status) === 'paid') return learners;
  const before = paidEarlier(inv);
  const total = (Number(inv.original_amount ?? inv.amount) || 0) + before;
  const paid = (Number(inv.amount_paid) || 0) + before;
  if (total <= 0 || paid <= 0) return 0;
  return Math.floor(learners * Math.min(1, paid / total));
}

export type SchoolCheck = {
  id: string;
  name: string;
  /** Active learners at this school today. */
  learners: number;
  billed: number;
  paid: number;
  /** Everything still owed, whichever term it is for. */
  owed: number;
  overdue: number;
  /** Families marked paid on the school's payment register for the term. */
  register: number;
};

export const SMALL_SCHOOL = 20;

export type WeeklyCheck = {
  paidLearners: number;
  billedLearners: number;
  learners: number;
  owed: number;
  overdue: number;
  schools: SchoolCheck[];
};

export function buildWeeklyCheck(input: {
  term: CheckTerm;
  window: { from: string; before: string };
  schools: Array<{ id: string; name: string }>;
  learnersBySchool: Map<string, number>;
  registerBySchool: Map<string, number>;
  invoices: CheckInvoice[];
  now?: Date;
}): WeeklyCheck {
  const { term, window, learnersBySchool, registerBySchool } = input;
  const now = input.now ?? new Date();
  const rows = new Map<string, SchoolCheck>();
  for (const s of input.schools) {
    rows.set(s.id, {
      id: s.id,
      name: s.name,
      learners: learnersBySchool.get(s.id) ?? 0,
      billed: 0,
      paid: 0,
      owed: 0,
      overdue: 0,
      register: registerBySchool.get(s.id) ?? 0,
    });
  }

  const inTerm = (inv: CheckInvoice): boolean => {
    const own = extractSchoolTermFromMetadata(inv.metadata);
    if (own) return own.periodLabel === term.academic_year && Number(own.termNumber) === term.term_number;
    const day = inv.created_at.slice(0, 10);
    return day >= window.from && day < window.before;
  };

  const familiesPaid = new Set<string>();
  let billed = 0;
  let paid = 0;
  let owed = 0;
  let overdue = 0;

  for (const inv of input.invoices) {
    const status = normalizeInvoiceStatus(inv.status);
    if (['cancelled', 'void', 'draft'].includes(status)) continue;

    if (inv.stream === 'individual') {
      // One learner may pay in parts; they are still one learner.
      if (status === 'paid' && inTerm(inv)) familiesPaid.add(inv.portal_user_id || inv.id);
      continue;
    }

    const row = inv.school_id ? rows.get(inv.school_id) : undefined;
    if (isOpenInvoice(status)) {
      const left = invoiceOutstandingAmount(inv);
      owed += left;
      if (row) row.owed += left;
      if (isOverdueInvoice(inv, now)) {
        overdue += left;
        if (row) row.overdue += left;
      }
    }
    if (inTerm(inv)) {
      const b = billedLearners(inv, row?.learners ?? 0);
      const p = paidLearners(inv, row?.learners ?? 0);
      billed += b;
      paid += p;
      if (row) {
        row.billed += b;
        row.paid += p;
      }
    }
  }

  const schools = [...rows.values()]
    .filter((r) => r.learners > 0 || r.billed > 0 || r.owed > 0)
    .sort((a, b) => b.owed - a.owed || b.learners - a.learners || a.name.localeCompare(b.name));

  return {
    paidLearners: paid + familiesPaid.size,
    billedLearners: billed + familiesPaid.size,
    learners: schools.reduce((n, s) => n + s.learners, 0),
    owed,
    overdue,
    schools,
  };
}

export type CheckAction = { title: string; detail: string; href: string };

const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-NG')}`;

/** What to do about the numbers, most useful first. Never more than three. */
export function nextActions(
  check: WeeklyCheck,
  targets: CheckTargets,
  ownersMet: number,
  /** Money recorded this term. Zero with learners in class means nobody has typed it in. */
  received = 1,
): CheckAction[] {
  const out: CheckAction[] = [];
  if (received <= 0 && check.learners > 0) {
    out.push({
      title: 'Record the money you have received',
      detail: 'No payment is recorded for this term, so the figures above cannot be right until it is.',
      href: '/dashboard/finance?workspace=invoices&ops=invoices',
    });
  }
  const unbilled = check.schools.filter((s) => s.learners > 0 && s.billed === 0);
  if (unbilled.length) {
    const biggest = [...unbilled].sort((a, b) => b.learners - a.learners);
    const count = unbilled.reduce((n, s) => n + s.learners, 0);
    out.push({
      title: `Send bills to ${unbilled.length} school${unbilled.length === 1 ? '' : 's'}`,
      detail: `${count} learners have no bill for this term. Start with ${biggest.slice(0, 2).map((s) => s.name).join(' and ')}.`,
      href: '/dashboard/finance?workspace=invoices&ops=invoices',
    });
  }
  const debtor = [...check.schools].sort((a, b) => b.overdue - a.overdue)[0];
  if (debtor?.overdue > 0) {
    out.push({
      title: `Call ${debtor.name} about ${naira(debtor.overdue)}`,
      detail: 'This is the largest late payment.',
      href: '/dashboard/finance?workspace=invoices&ops=invoices',
    });
  }
  if (ownersMet < targets.owners) {
    const left = targets.owners - ownersMet;
    out.push({
      title: `Meet ${left} more school owner${left === 1 ? '' : 's'}`,
      detail: 'Print the one-page proposal and take it with you.',
      href: '/dashboard/partnerships',
    });
  }
  return out.slice(0, 3);
}

/** The seven days ending on this day, so the page reads the same whichever day it is opened. */
export function lastSevenDays(day: string): { from: string; to: string } {
  const from = new Date(new Date(`${day}T00:00:00Z`).getTime() - 6 * 86_400_000);
  return { from: from.toISOString().slice(0, 10), to: day };
}
