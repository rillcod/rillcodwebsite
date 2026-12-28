import { normalizeCollectionClass } from '@/lib/billing/class-grouping';
import { changeRecord, registerKey } from './record-payment';
import type { ListRow } from './who-paid';

/** The payment type kept on a class fee paid online. */
export const CLASS_FEE = 'class_fee';
const rowId = (transactionId: string) => `online-${transactionId}`;
type Paid = { id: string; amount: unknown; school_id?: string | null; portal_user_id?: string | null; transaction_reference?: string | null; paid_at?: string | null };
const termOf = (meta: any) => (/^\d{4}-[123]$/.test(meta?.term ?? '') ? String(meta.term) : null);

/** Writes a class fee paid online on the school's own list, in the term it was paid for. Safe to run twice. */
export async function recordOnlinePayment(db: any, tx: Paid, meta: any): Promise<void> {
  const term = termOf(meta), amount = Number(tx.amount) || 0;
  if (!tx.school_id || !tx.portal_user_id || !term || amount <= 0) throw new Error(`Class fee ${tx.transaction_reference} does not say the learner, school and term.`);
  const { data, error } = await db.from('portal_users').select('id, full_name, grade, section_class').eq('id', tx.portal_user_id).maybeSingle();
  if (error || !data) throw new Error(error?.message ?? 'The learner of this payment was not found.');
  const row: ListRow = {
    uid: rowId(tx.id), student_id: data.id, full_name: data.full_name, class_label: normalizeCollectionClass(data.grade || data.section_class || '') || '—',
    amount, receipt_no: tx.transaction_reference ?? '', payment_date: (tx.paid_at ?? new Date().toISOString()).slice(0, 10), on_system: true, via: 'online',
  };
  const done = await changeRecord<ListRow[]>(db, registerKey(tx.school_id, term), null, (before) => { const rows = Array.isArray(before) ? before : []; return rows.some((r) => r.uid === row.uid) ? rows : [...rows, row]; });
  if (!done.ok) throw new Error(done.error);
}

/** Takes a refunded class fee off the list again. */
export async function dropOnlinePayment(db: any, transactionId: string): Promise<void> {
  const { data, error } = await db.from('payment_transactions').select('school_id, payment_gateway_response').eq('id', transactionId).maybeSingle();
  if (error) throw new Error(error.message);
  const meta = data?.payment_gateway_response, term = termOf(meta);
  if (meta?.payment_type !== CLASS_FEE || !data.school_id || !term) return;
  const done = await changeRecord<ListRow[]>(db, registerKey(data.school_id, term), null, (before) => (Array.isArray(before) ? before : []).filter((r) => r.uid !== rowId(transactionId)));
  if (!done.ok) throw new Error(done.error);
}
