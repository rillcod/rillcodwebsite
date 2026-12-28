import { billTerm, termName } from './invoice-term';
import { billedLearners, paidEarlier, type CheckInvoice } from './weekly-check';

/**
 * Each school has its own river: every term's invoice, and every naira that reached Rillcod, in one line from
 * the first term to today. Money above one term's bill flows to the oldest bill still open, and what is left waits
 * for the next one. Nothing here is stored. It is worked out from the invoices and payments each time, so a
 * correction to one of them corrects everything after it.
 */
export type RiverInvoice = CheckInvoice & { invoice_number?: string | null };
export type Bend = {
  term: string; name: string; /** What Rillcod is due for the term. */ due: number; /** New money that came for the term. */ got: number;
  /** Paid with money from another term. */ fromOther: number; /** Still to be paid. */ left: number; /** More than the term needed, and not used elsewhere. */ spare: number;
  /** How many learners the invoice was for. Null when it was for the whole school, or there is no invoice. */ seats: number | null;
  invoices: Array<{ id: string; number: string; status: string }>;
};
export type River = { bends: Bend[]; /** Above zero: Rillcod holds this for the school. Below zero: the school still has it to pay. */ balance: number; /** Money from other terms that pays an open invoice, by invoice. */ credits: Record<string, number> };

const num = (v: unknown) => Math.max(0, Number(v) || 0);
const round = (n: number) => Math.round(n * 100) / 100;
const dead = (status: unknown) => /cancel|void|draft/i.test(String(status ?? ''));

/** What truly came in on one invoice. A paid invoice with no amount written was paid in full. */
export function cameIn(inv: RiverInvoice): number {
  const total = num(inv.original_amount ?? inv.amount), written = num(inv.amount_paid);
  const paid = written || (String(inv.status).toLowerCase() === 'paid' ? total : 0);
  return Math.max(paid, paid >= total ? total + num((inv.metadata as any)?.overpayment_credit) : 0);
}

export function riverOf(input: {
  invoices: readonly RiverInvoice[];
  /** Money the school sent that was not written on an invoice. */ handed?: ReadonlyArray<{ term: string; amount: number }>;
  /** For a school that collects with receipts: Rillcod's part of what came in, and what families paid to us online. */ shares?: ReadonlyMap<string, { due: number; online: number }>;
}): River {
  const bends = new Map<string, Bend & { open: Array<{ id: string; left: number }>; carried: number }>();
  const at = (term: string) => { if (!bends.has(term)) bends.set(term, { term, name: termName(term), due: 0, got: 0, fromOther: 0, left: 0, spare: 0, seats: null, invoices: [], open: [], carried: 0 }); return bends.get(term)!; };
  const live = input.invoices.filter((i) => !i.portal_user_id && !dead(i.status) && billTerm(i));
  let credit = 0;
  for (const [term, group] of [...Map.groupBy(live, (i) => billTerm(i)!)].sort(([a], [b]) => a.localeCompare(b))) {
    const bend = at(term);
    let whole = false, seats = 0;
    for (const inv of group) {
      const before = paidEarlier(inv), total = num(inv.original_amount ?? inv.amount), paid = cameIn(inv);
      // A "previous deposit" line is new money, unless it is what an earlier term had left over.
      const said = (inv.metadata as any)?.carried_credit, carried = said != null ? Math.min(before, num(said)) : Math.min(before, Math.max(0, credit));
      bend.due += total + before; bend.got += paid + before - carried; bend.carried += carried;
      credit += paid + before - carried - (total + before);
      const n = billedLearners(inv, 0); if (n > 1) seats += n; else whole = true;
      bend.invoices.push({ id: inv.id, number: inv.invoice_number ?? '', status: inv.status });
      if (total - paid > 0.01) bend.open.push({ id: inv.id, left: total - paid });
    }
    bend.seats = whole ? null : seats;
    credit = Math.max(0, credit);
  }
  // A school with no invoice for the term owes Rillcod's part of what its families paid.
  for (const [term, s] of input.shares ?? []) { const had = bends.get(term); if (!had?.invoices.length && s.due > 0) at(term).due += s.due; if (s.online > 0) at(term).got += s.online; }
  for (const h of input.handed ?? []) if (/^\d{4}-[123]$/.test(h.term)) at(h.term).got += num(h.amount);

  const line = [...bends.values()].sort((a, b) => a.term.localeCompare(b.term));
  for (const b of line) { b.left = round(Math.max(0, b.due - b.got)); b.spare = round(Math.max(0, b.got - b.due)); }
  const credits: Record<string, number> = {};
  for (const need of line) {
    for (const from of line) {
      if (need.left <= 0) break;
      const move = Math.min(need.left, from.spare);
      if (from === need || move <= 0) continue;
      from.spare = round(from.spare - move); need.left = round(need.left - move); need.fromOther = round(need.fromOther + move);
    }
    // Money for this term that is not written on its invoice pays the invoice too.
    let flow = round(need.open.reduce((n, o) => n + o.left, 0) - need.left);
    for (const o of need.open) { const pay = round(Math.min(o.left, Math.max(0, flow))); if (pay > 0) { credits[o.id] = pay; flow = round(flow - pay); } }
  }
  return { bends: line.map(({ open: _, carried: __, ...b }) => b), balance: round(line.reduce((n, b) => n + b.spare - b.left, 0)), credits };
}

/** The school's invoice for the term is fully paid, so its learners are paid for. */
export const isCovered = (bend: Bend | undefined): bend is Bend => !!bend && bend.invoices.length > 0 && bend.due > 0 && bend.left < 1;
/** In words, for the page and the paper. */
export const riverWords = (balance: number, say: (n: number) => string) => balance > 0 ? `Rillcod is holding ${say(balance)} for the school. It pays the next invoice.` : balance < 0 ? `The school still has ${say(-balance)} to pay, all terms together.` : 'Nothing is left to pay on either side.';
