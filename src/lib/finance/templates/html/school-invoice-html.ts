import { brandContactLine } from '@/config/brand';
import { invoiceSheetHtml, invoiceMoney, type InvoiceSheetRow, type InvoiceSheetSum } from './invoice-sheet';

/**
 * A school invoice made in the invoice builder. The live preview, the print-out and the saved invoice's PDF page
 * all come from here, so they always look alike.
 */

export interface PricingTierRow {
  label: string;
  count: number;
  rate: number;
  total: number;
}

export interface SchoolInvoiceHTMLInput {
  sch: { name: string };
  isFixed: boolean;
  isTiered?: boolean;
  tiers?: PricingTierRow[];
  count: number;
  ratePerChild: number;
  fixedPrice: number;
  quotaPct: number;
  subtotal: number;
  deposit: number;
  rillcodShare: number;
  schoolShare: number;
  balance: number;
  overpaymentCredit?: number;
  revenueShareOn: boolean;
  dateStr: string;
  dueStr: string;
  docRef: string;
  payToAcc?: { bank_name: string; account_number: string; account_name: string; payment_note?: string | null } | null;
  showRevenueShare: boolean;
  showWhatsapp: boolean;
  paymentMethod?: string;
  notes: string;
  currency?: string;
}

const PAY_BY: Record<string, string> = {
  bank_transfer: 'Bank transfer', cash: 'Cash', pos: 'POS', cheque: 'Cheque', online: 'Online payment',
};

export function buildSchoolInvoiceHTML(p: SchoolInvoiceHTMLInput): string {
  const money = invoiceMoney(p.currency);
  const credit = p.overpaymentCredit ?? 0;
  const tiers = p.isTiered ? p.tiers ?? [] : [];
  const rows: InvoiceSheetRow[] = tiers.length > 0
    ? tiers.map((t) => ({ name: t.label, cells: [String(t.count), money(t.rate), money(t.total)] }))
    : p.isFixed
      ? [{ name: 'STEM, AI and Coding: fixed school package', note: 'All learners included', cells: [money(p.subtotal)] }]
      : [{ name: 'STEM, AI and Coding programme fee', cells: [String(p.count), money(p.ratePerChild), money(p.subtotal)] }];

  const sums: InvoiceSheetSum[] = [
    { label: 'Total fee', value: money(p.subtotal) },
    ...(p.revenueShareOn ? [{ label: `Less school's share (${100 - p.quotaPct}%)`, value: `- ${money(p.schoolShare)}` }] : []),
    ...(p.deposit > 0 ? [{ label: 'Less already paid', value: `- ${money(p.deposit)}` }] : []),
  ];

  return invoiceSheetHtml({
    title: 'School Invoice',
    number: p.docRef,
    status: credit > 0 ? `Paid, ${money(credit)} credit` : p.balance <= 0 ? 'Fully paid' : 'Awaiting payment',
    statusTone: p.balance <= 0 ? 'good' : 'waiting',
    billTo: { name: p.sch.name, lines: ['Partner school'] },
    facts: [
      { label: 'Date', value: p.dateStr },
      { label: 'Due', value: p.dueStr },
      { label: 'Pay by', value: p.paymentMethod ? PAY_BY[p.paymentMethod] ?? p.paymentMethod : PAY_BY.bank_transfer },
    ],
    columns: p.isFixed && tiers.length === 0 ? ['Description', 'Amount'] : ['Description', 'Learners', 'Rate per child', 'Amount'],
    rows,
    sums,
    total: { label: 'Amount to pay', value: money(p.balance) },
    credit: credit > 0 ? `${money(credit)} was paid above this term's bill. It will be taken off the next one.` : undefined,
    shares: p.showRevenueShare && p.revenueShareOn ? [
      { label: `Rillcod Technologies (${p.quotaPct}%)`, value: money(p.rillcodShare) },
      { label: `${p.sch.name} (${100 - p.quotaPct}%)`, value: money(p.schoolShare) },
    ] : undefined,
    account: p.payToAcc,
    message: p.showWhatsapp ? `After paying, please send the receipt on WhatsApp. ${brandContactLine(' · ')}` : undefined,
    notes: p.notes,
    signatures: ['School Principal or Authority', 'Rillcod Technologies', 'Finance Officer and Stamp'],
  });
}
