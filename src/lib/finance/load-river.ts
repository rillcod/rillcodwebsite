import 'server-only';
import { loadResolvedBillingRate } from '@/lib/billing/docs-data';
import { fetchRowsByIds, allRows } from '@/lib/supabase/fetch-all-rows';
import { priceTerms } from './load-who-paid';
import { riverOf, type River, type RiverInvoice } from './school-river';
import { share, type Handed, type ListRow } from './who-paid';
import type { WorkspaceRecordDto } from './workspace-store';

export const RIVER_INVOICE = 'id, school_id, portal_user_id, invoice_number, amount, original_amount, amount_paid, amount_remaining, status, due_date, items, metadata, created_at';

/** The river of one school, from what is already loaded. */
export function schoolRiver(records: readonly WorkspaceRecordDto[], invoices: readonly RiverInvoice[], agreedPct: number | null): River {
  const live = records.filter((r) => !r.deleted), { terms } = priceTerms(records, agreedPct, invoices.filter((i) => !/cancel|void/i.test(i.status ?? '')) as any);
  const shares = new Map<string, { due: number; online: number }>();
  for (const r of live) if (r.kind === 'sbs_register' && Array.isArray(r.payload) && r.academicYear && r.termNumber) {
    const rows = r.payload as ListRow[];
    shares.set(`${r.academicYear}-${r.termNumber}`, { due: share(rows.map((x) => Number(x.amount) || 0), terms).rillcod, online: rows.filter((x) => x.via === 'online').reduce((n, x) => n + (Number(x.amount) || 0), 0) });
  }
  const handed = (live.find((r) => r.kind === 'sbs_pricing')?.payload as { handed?: Handed[] } | undefined)?.handed;
  return riverOf({ invoices, shares, handed: Array.isArray(handed) ? handed : [] });
}

/** Many schools at once: two reads, and a rate only for a school that keeps a payment list. */
export async function loadRivers(db: any, schoolIds: ReadonlyArray<string | null | undefined>): Promise<Map<string, River>> {
  const ids = [...new Set(schoolIds.filter(Boolean) as string[])];
  if (!ids.length) return new Map();
  const [bills, saved] = await Promise.all([
    fetchRowsByIds<any>(ids, (some) => allRows<any>(db.from('invoices').select(RIVER_INVOICE).in('school_id', some).is('portal_user_id', null)) as any),
    fetchRowsByIds<any>(ids, (some) => allRows<any>(db.from('finance_workspace_records').select('id, school_id, kind, academic_year, term_number, payload, updated_at, deleted_at').in('kind', ['sbs_register', 'sbs_pricing', 'settlement_config', 'settlement_template']).is('deleted_at', null).in('school_id', some)) as any),
  ]);
  if (bills.error || saved.error) throw new Error((bills.error ?? saved.error)!.message);
  return new Map(await Promise.all(ids.map(async (id) => {
    const records = saved.data.filter((r) => r.school_id === id).map((r) => ({ kind: r.kind, academicYear: r.academic_year == null ? null : String(r.academic_year), termNumber: r.term_number == null ? null : String(r.term_number), payload: r.payload, updatedAt: r.updated_at, deleted: false })) as unknown as WorkspaceRecordDto[];
    const rate = records.some((r) => r.kind === 'sbs_register') ? await loadResolvedBillingRate(id).catch(() => null) : null;
    return [id, schoolRiver(records, bills.data.filter((b) => b.school_id === id), rate?.source === 'agreed_terms' ? rate.rate : null)] as const;
  })));
}

/** Marks each school invoice with the money from other terms that already pays it. */
export async function withRiver<T extends { id: string; school_id?: string | null; portal_user_id?: string | null }>(db: any, invoices: readonly T[]): Promise<Array<T & { from_credit?: number }>> {
  const rivers = await loadRivers(db, invoices.filter((i) => !i.portal_user_id).map((i) => i.school_id));
  return invoices.map((i) => { const n = i.portal_user_id ? 0 : rivers.get(i.school_id ?? '')?.credits[i.id] ?? 0; return n > 0 ? { ...i, from_credit: n } : i; });
}
