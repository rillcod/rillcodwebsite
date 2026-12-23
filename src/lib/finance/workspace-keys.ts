/**
 * Finance Document Center workspace keys.
 *
 * The SBS register, pricing, Split & Settlement inputs and manual receipt ledger
 * are addressed by string keys (historically localStorage keys). This module is
 * the ONE place that knows their shapes, so the browser cache and the database
 * (`finance_workspace_records.record_key`) always agree on what a key means.
 *
 * Per-user UI preferences (view filters, AI import prefs/drafts, last school)
 * are deliberately NOT workspace records — they stay on the device.
 */

/** The kinds finance owns. The same store also holds class lists, which finance must never read. */
export const FINANCE_KINDS = [
  'sbs_register', 'sbs_register_legacy', 'sbs_pricing',
  'settlement_config', 'settlement_template', 'manual_receipts',
] as const;
export type WorkspaceKind = (typeof FINANCE_KINDS)[number];

export interface ParsedWorkspaceKey {
  key: string;
  kind: WorkspaceKind;
  schoolId: string;
  academicYear: string | null;
  termNumber: '1' | '2' | '3' | null;
  section: string | null;
}

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

// Order matters: the template prefix must be tried before the settlement prefix.
const PATTERNS: Array<{ kind: WorkspaceKind; re: RegExp; groups: Array<'year' | 'term' | 'section'> }> = [
  { kind: 'sbs_register', re: new RegExp(`^rillcod_manual_collection_sheet_(${UUID})_(\\d{4})_T([123])$`), groups: ['year', 'term'] },
  { kind: 'sbs_register_legacy', re: new RegExp(`^rillcod_manual_sheet_v1_(${UUID})_(\\d{4})_([123])$`), groups: ['year', 'term'] },
  { kind: 'sbs_pricing', re: new RegExp(`^rillcod_manual_sheet_pricing_(${UUID})$`), groups: [] },
  { kind: 'settlement_template', re: new RegExp(`^rillcod_special_settlement_template_(${UUID})$`), groups: [] },
  {
    kind: 'settlement_config',
    re: new RegExp(`^rillcod_special_settlement_(${UUID})_(\\d{4})_(primary|junior_secondary|senior_secondary|secondary)$`),
    groups: ['year', 'section'],
  },
  { kind: 'manual_receipts', re: new RegExp(`^rillcod_manual_receipts_(${UUID})_(\\d{4})_T([123])$`), groups: ['year', 'term'] },
];

/** Every prefix that may hold a workspace record (used to scan the device cache). */
export const WORKSPACE_KEY_PREFIXES = [
  'rillcod_manual_collection_sheet_',
  'rillcod_manual_sheet_v1_',
  'rillcod_manual_sheet_pricing_',
  'rillcod_special_settlement_',
  'rillcod_manual_receipts_',
] as const;

export function parseWorkspaceKey(key: string): ParsedWorkspaceKey | null {
  if (typeof key !== 'string' || key.length > 200) return null;
  for (const p of PATTERNS) {
    const m = key.match(p.re);
    if (!m) continue;
    const out: ParsedWorkspaceKey = {
      key,
      kind: p.kind,
      schoolId: m[1].toLowerCase(),
      academicYear: null,
      termNumber: null,
      section: null,
    };
    p.groups.forEach((g, i) => {
      const v = m[i + 2];
      if (g === 'year') out.academicYear = v;
      else if (g === 'term') out.termNumber = v as '1' | '2' | '3';
      else out.section = v;
    });
    return out;
  }
  return null;
}

export function isWorkspaceKey(key: string | null | undefined): key is string {
  return Boolean(key) && parseWorkspaceKey(key as string) !== null;
}

/** Row count + money total of a payload, for listings and history without opening the payload. */
export function summarizeWorkspacePayload(kind: WorkspaceKind, payload: unknown): { rowCount: number; totalAmount: number } {
  if ((kind === 'sbs_register' || kind === 'sbs_register_legacy') && Array.isArray(payload)) {
    const totalAmount = payload.reduce((s, r) => s + (Number((r as { amount?: unknown })?.amount) || 0), 0);
    return { rowCount: payload.length, totalAmount: Math.round(totalAmount * 100) / 100 };
  }
  if (kind === 'manual_receipts' && payload && typeof payload === 'object') {
    const vals = Object.values(payload as Record<string, { amount?: unknown }>);
    const totalAmount = vals.reduce((s, v) => s + (Number(v?.amount) || 0), 0);
    return { rowCount: vals.length, totalAmount: Math.round(totalAmount * 100) / 100 };
  }
  if (kind === 'settlement_config' && payload && typeof payload === 'object') {
    const p = payload as { pupils?: Record<string, unknown>; sssPupils?: Record<string, unknown> };
    const sum = (o?: Record<string, unknown>) => Object.values(o ?? {}).reduce<number>((s, v) => s + (parseInt(String(v ?? ''), 10) || 0), 0);
    return { rowCount: sum(p.pupils) + sum(p.sssPupils), totalAmount: 0 };
  }
  return { rowCount: 0, totalAmount: 0 };
}

function rowName(row: RegisterRow): string {
  return String(row?.full_name ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
}

type RegisterRow = { uid?: string; full_name?: string; receipt_no?: string };

/**
 * Database register plus the rows only this device has. The same payment entered or
 * imported on two devices has different uids, so rows also match on name + receipt
 * (a device row without a receipt matches on name alone). Database rows win.
 */
export function mergeRegisterRows<T extends RegisterRow>(server: T[], local: T[]): T[] {
  const uids = new Set(server.map((r) => r?.uid).filter(Boolean));
  const names = new Set(server.map(rowName).filter(Boolean));
  const receipts = new Set(server.map((r) => `${rowName(r)}|${String(r?.receipt_no ?? '').trim().toLowerCase()}`));
  const extra = local.filter((r) => {
    if (!r || (r.uid && uids.has(r.uid))) return false;
    const name = rowName(r);
    if (!name) return true;
    const receipt = String(r.receipt_no ?? '').trim().toLowerCase();
    return receipt ? !receipts.has(`${name}|${receipt}`) : !names.has(name);
  });
  return [...server, ...extra];
}

/** Combine a never-synced device copy with the database copy. Settings are not mergeable: the database wins. */
export function mergeWorkspacePayload(kind: WorkspaceKind, server: unknown, local: unknown): unknown {
  if ((kind === 'sbs_register' || kind === 'sbs_register_legacy') && Array.isArray(server) && Array.isArray(local)) {
    return mergeRegisterRows(server, local);
  }
  const isMap = (v: unknown) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  if (kind === 'manual_receipts' && isMap(server) && isMap(local)) {
    return { ...(local as object), ...(server as object) };
  }
  return server;
}

/** Key order (Postgres jsonb reorders keys) and the settlement's "linkedAt" stamp are not changes. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined && k !== 'linkedAt')
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function sameWorkspacePayload(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}
