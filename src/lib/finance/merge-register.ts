import {
  collectionGradeRank,
  extractParentGrade,
  normalizeCollectionClass,
  smartTitleCaseName,
} from '@/lib/billing/class-grouping';
import type { ManualSheetEntry } from '@/lib/billing/statement-html';
import { nameTokenKey } from './extract-finance-rows';

export interface IncomingRegisterRow {
  student_name: string;
  class_label: string;
  amount: number;
  receipt_no: string;
  payment_date: string;
  orig_uid?: string;
  student_id?: string | null;
  on_system?: boolean;
}

const receiptKey = (r: string | undefined) => (r || '').trim().toLowerCase();

/**
 * Is this the same payment? Two different receipt numbers are always two payments, even for the same
 * name. Without a receipt to compare, the class must not disagree.
 */
function isSamePayment(a: ManualSheetEntry, b: { class_label: string; receipt_no: string }): boolean {
  const ra = receiptKey(a.receipt_no);
  const rb = receiptKey(b.receipt_no);
  if (ra && rb) return ra === rb;
  const ca = normalizeCollectionClass(a.class_label);
  const cb = normalizeCollectionClass(b.class_label);
  return !ca || !cb || extractParentGrade(ca) === extractParentGrade(cb);
}

/** Puts imported rows into a term's learner list: fills gaps in rows already there, adds the rest. */
export function mergeRegisterRows(
  existing: ManualSheetEntry[],
  incoming: IncomingRegisterRow[],
  newUid: () => string,
): { rows: ManualSheetEntry[]; added: number; updated: number; repeated: number } {
  const rows = existing.map((e) => ({ ...e }));
  const byName = new Map<string, number[]>();
  rows.forEach((e, i) => {
    const k = nameTokenKey(e.full_name);
    byName.set(k, [...(byName.get(k) ?? []), i]);
  });
  const touched = new Set<number>();
  let added = 0;
  let updated = 0;
  let repeated = 0;

  for (const r of incoming) {
    const name = smartTitleCaseName(r.student_name);
    if (!name) continue;
    const key = nameTokenKey(name) || name.toLowerCase();
    // Never invent a class: a row without one stays without one, so it is seen and fixed.
    const row = {
      class_label: normalizeCollectionClass(r.class_label),
      amount: Number(r.amount) || 0,
      receipt_no: r.receipt_no.trim(),
      payment_date: r.payment_date.trim(),
    };
    const same = (byName.get(key) ?? []).filter((i) => isSamePayment(rows[i], row));
    // The exact receipt first, then a row still waiting for its receipt
    const hit = same.find((i) => receiptKey(rows[i].receipt_no) === receiptKey(row.receipt_no)) ?? same[0];

    if (hit === undefined) {
      byName.set(key, [...(byName.get(key) ?? []), rows.length]);
      touched.add(rows.length);
      rows.push({
        uid: r.orig_uid || newUid(),
        student_id: r.student_id ?? null,
        full_name: name,
        on_system: Boolean(r.on_system),
        ...row,
      });
      added++;
      continue;
    }
    const prev = rows[hit];
    rows[hit] = {
      ...prev,
      class_label: row.class_label || prev.class_label,
      amount: row.amount > 0 ? row.amount : prev.amount,
      receipt_no: row.receipt_no || prev.receipt_no,
      payment_date: row.payment_date || prev.payment_date,
      student_id: prev.student_id ?? r.student_id ?? null,
      on_system: prev.on_system || Boolean(r.on_system),
    };
    if (touched.has(hit)) repeated++;
    else {
      touched.add(hit);
      updated++;
    }
  }

  rows.sort((a, b) =>
    collectionGradeRank(a.class_label) - collectionGradeRank(b.class_label)
    || normalizeCollectionClass(a.class_label).localeCompare(normalizeCollectionClass(b.class_label), undefined, { numeric: true, sensitivity: 'base' })
    || a.full_name.localeCompare(b.full_name, undefined, { sensitivity: 'base' }));
  return { rows, added, updated, repeated };
}
