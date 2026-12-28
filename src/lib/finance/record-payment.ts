import { listKey } from '@/lib/finance/learner-list';
import { parseKeyForSchool, writeWorkspaceRecord } from '@/lib/finance/workspace-store';
import { normalizeCollectionClass } from '@/lib/billing/class-grouping';
import { fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';
import { docReceipts, docsIntoList, type ListRow, type Writer } from './who-paid';

const TRIES = 4;

/**
 * Changes one saved finance record from its newest copy. Another person saving at the same moment
 * makes this read again, so nobody's entry is lost.
 */
export async function changeRecord<T>(db: any, key: string, actorId: string | null, change: (before: T | null) => T): Promise<{ ok: true; value: T } | { ok: false; status: number; error: string }> {
  const parsed = parseKeyForSchool(key);
  if (!parsed) return { ok: false, status: 400, error: 'This list could not be found.' };
  for (let i = 0; i < TRIES; i++) {
    const { data, error } = await db.from('finance_workspace_records').select('payload, revision, deleted_at').eq('record_key', parsed.key).maybeSingle();
    if (error) return { ok: false, status: 500, error: error.message };
    const value = change(data && !data.deleted_at ? data.payload : null);
    const done = await writeWorkspaceRecord(db, { parsed, payload: value, baseRevision: data?.revision ?? null, actorId });
    if (done.ok) return { ok: true, value };
    if (done.status !== 409) return done;
  }
  return { ok: false, status: 409, error: 'Somebody else is changing this list. Please try again.' };
}

export const registerKey = (schoolId: string, term: string) => { const [year, t] = term.split('-'); return listKey(schoolId, year, t); };
export const pricingKey = (schoolId: string) => `rillcod_manual_sheet_pricing_${schoolId}`;

/** The billing document was saved: its receipts go into the one list the SBS sheet, the payments page and the teacher all read. */
export async function docsToList(db: any, schoolId: string, term: string, papers: unknown, actorId: string | null): Promise<void> {
  const { data: saved, error } = await db.from('finance_workspace_records').select('payload').eq('record_key', registerKey(schoolId, term)).is('deleted_at', null).maybeSingle();
  if (error) throw new Error(error.message);
  const now = (Array.isArray(saved?.payload) ? saved.payload : []) as ListRow[];
  const { data: prices } = await db.from('finance_workspace_records').select('payload').eq('record_key', pricingKey(schoolId)).is('deleted_at', null).maybeSingle();
  const docs = docReceipts(papers, Number(prices?.payload?.fee) || 0);
  if (!docs.length && !now.some((r) => r.doc)) return;
  const people = await fetchRowsByIds<any>(docs.map((d) => d.id).filter((id) => /^[0-9a-f-]{36}$/i.test(id)), (ids) => db.from('portal_users').select('id, full_name, grade, section_class').eq('school_id', schoolId).eq('role', 'student').in('id', ids));
  if (people.error) throw new Error(people.error.message);
  const learners = new Map(people.data.map((p) => [p.id as string, { name: p.full_name as string, classLabel: normalizeCollectionClass(p.grade || p.section_class || '') }]));
  if (JSON.stringify(docsIntoList(now, docs, learners)) === JSON.stringify(now)) return;
  const done = await changeRecord<ListRow[]>(db, registerKey(schoolId, term), actorId, (before) => docsIntoList(Array.isArray(before) ? before : [], docs, learners));
  if (!done.ok) throw new Error(done.error);
}

export type Paid = { learner: { id: string; name: string; classLabel: string }; uid?: string | null; receipt: string; date: string; amount: number; photo: string | null; by: Writer };

/** Marks learners as paid with the school fees, or takes that mark off. Payments with a receipt are never touched. */
export function markWithFees(rows: readonly ListRow[], people: ReadonlyArray<Paid['learner'] & { fee: number }>, paid: boolean, by: Writer, newUid: () => string): ListRow[] {
  const ids = new Set(people.map((p) => p.id));
  if (!paid) return rows.filter((r) => !(r.via === 'school' && r.student_id && ids.has(r.student_id)));
  const have = new Set(rows.filter((r) => Number(r.amount) > 0).map((r) => r.student_id));
  return [...rows, ...people.filter((p) => !have.has(p.id)).map((p): ListRow => ({ uid: newUid(), student_id: p.id, full_name: p.name, class_label: p.classLabel || '—', amount: p.fee, receipt_no: '', payment_date: by.on.slice(0, 10), on_system: true, via: 'school', by }))];
}

/** Adds a payment to the list, or completes the one it belongs to. */
export function putPayment(rows: readonly ListRow[], paid: Paid, newUid: () => string): ListRow[] {
  const receipt = paid.receipt.trim();
  const at = paid.uid ? rows.findIndex((r) => r.uid === paid.uid) : -1;
  if (at >= 0) return rows.map((r, i) => i !== at ? r : { ...r, student_id: paid.learner.id, on_system: true, receipt_no: receipt, payment_date: paid.date, amount: paid.amount, by: paid.by, ...(paid.photo ? { photo: paid.photo } : {}) });
  return [...rows, { uid: newUid(), student_id: paid.learner.id, full_name: paid.learner.name, class_label: paid.learner.classLabel || '—', amount: paid.amount, receipt_no: receipt, payment_date: paid.date, on_system: true, by: paid.by, ...(paid.photo && { photo: paid.photo }) }];
}
