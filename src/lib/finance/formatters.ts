/**
 * Finance formatting helpers — currency, dates, VAT.
 * Shared by UI and PDF templates so the numbers on a learner's
 * screen always match the numbers on the printed receipt.
 */

const SYMBOLS: Record<string, string> = {
  NGN: '₦',
  USD: '$',
  EUR: '€',
  GBP: '£',
  ZAR: 'R',
  KES: 'KSh',
  GHS: 'GH₵',
};

export function currencySymbol(code: string | null | undefined): string {
  if (!code) return '₦';
  return SYMBOLS[code.toUpperCase()] ?? code.toUpperCase();
}

export function formatMoney(
  amount: number | string | null | undefined,
  currency = 'NGN',
  opts: { withCode?: boolean; minFrac?: number; maxFrac?: number } = {},
): string {
  const n = Number(amount ?? 0);
  if (!Number.isFinite(n)) return `${currencySymbol(currency)}0`;
  const formatted = n.toLocaleString('en-NG', {
    minimumFractionDigits: opts.minFrac ?? 0,
    maximumFractionDigits: opts.maxFrac ?? 2,
  });
  const prefix = currencySymbol(currency);
  return opts.withCode ? `${prefix}${formatted} ${currency.toUpperCase()}` : `${prefix}${formatted}`;
}

export function formatLongDate(iso: string | Date | null | undefined): string {
  return formatShortDate(iso);
}

export function formatShortDate(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  try {
    if (iso instanceof Date) {
      return Number.isNaN(iso.getTime()) ? '—' : `${iso.getDate()}/${iso.getMonth() + 1}/${iso.getFullYear()}`;
    }
    const raw = String(iso).trim();
    if (!raw) return '—';
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    if (dateOnly) {
      return `${parseInt(dateOnly[3], 10)}/${parseInt(dateOnly[2], 10)}/${dateOnly[1]}`;
    }
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? raw : `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
  } catch {
    return '—';
  }
}

/** Default Rillcod VAT rate — currently 0% (non-VAT registered). Update here when that changes. */
export const VAT_RATE = 0;
export function calculateVAT(subtotal: number) {
  return +(subtotal * VAT_RATE).toFixed(2);
}
