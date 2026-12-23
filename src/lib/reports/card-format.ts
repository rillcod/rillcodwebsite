/**
 * The report card format an admin has set for everyone, for one term or a whole session.
 * Each choice is its own app_settings row, so two admins setting two terms never overwrite
 * each other, and a finished term keeps the format it was printed in.
 */
import { normalizePeriodLabel, normalizeTermLabel } from './academic-period';

export type CardTemplate = 'standard' | 'modern' | 'printable';
export type CardStyle = 'industrial' | 'executive' | 'futuristic';
export type CardFormat = { template: CardTemplate; style: CardStyle };
export type CardFormatRow = { key: string; value: string | null };
export type CardFormatLock = CardFormat & { scope: 'term' | 'session'; label: string };

export const CARD_FORMAT_KEY_PREFIX = 'report_card_format:';

export const CARD_TEMPLATE_LABELS: Record<CardTemplate, string> = {
  standard: 'Standard', modern: 'Modern', printable: 'Print-friendly',
};
export const CARD_STYLE_LABELS: Record<CardStyle, string> = {
  industrial: 'Black and white', executive: 'Gold', futuristic: 'Blue',
};

const periodKey = (period: unknown) => normalizePeriodLabel(period as string).replace(/\s+/g, '').replace(/-/g, '/');
const termKey = (term: unknown) => normalizeTermLabel(term as string).replace(/\s+/g, ' ').toLowerCase();

/** Leave the term out to cover the whole session. Null when the session is not known. */
export function cardFormatKey(period: unknown, term?: unknown): string | null {
  const session = periodKey(period);
  if (!session) return null;
  return `${CARD_FORMAT_KEY_PREFIX}${session}:${term === undefined ? 'all' : termKey(term) || 'all'}`;
}

export function isCardFormatKey(key: string): boolean {
  return /^report_card_format:\d{4}\/\d{4}:[a-z][a-z -]{1,30}$/.test(key);
}

export function parseCardFormat(value: unknown): CardFormat | null {
  try {
    const raw = typeof value === 'string' ? JSON.parse(value) : value;
    if (!raw || !Object.hasOwn(CARD_TEMPLATE_LABELS, raw.template) || !Object.hasOwn(CARD_STYLE_LABELS, raw.style)) return null;
    return { template: raw.template, style: raw.style };
  } catch {
    return null;
  }
}

/** The term's own choice wins over the session's. Null means nobody has locked it. */
export function cardFormatLock(
  rows: readonly CardFormatRow[] | null | undefined,
  report: { report_period?: string | null; report_term?: string | null } | null | undefined,
): CardFormatLock | null {
  const find = (key: string | null) => (key ? parseCardFormat(rows?.find((row) => row.key === key)?.value) : null);
  const period = periodKey(report?.report_period);
  const term = termKey(report?.report_term);
  if (!period) return null;
  const forTerm = term ? find(cardFormatKey(period, term)) : null;
  if (forTerm) return { ...forTerm, scope: 'term', label: `${normalizeTermLabel(report?.report_term)} ${period}` };
  const forSession = find(cardFormatKey(period));
  return forSession ? { ...forSession, scope: 'session', label: `the whole ${period} session` } : null;
}
