export type SchoolInvoice = { amount: number | string | null; status: string | null; due_date: string | null };

/** Every invoice we sent to schools, in three heaps. Drafts and cancelled ones are not owed, so they are left out. */
export function sumInvoices(rows: readonly SchoolInvoice[], now = new Date()) {
  const today = new Date(now.getTime() + 3_600_000).toISOString().slice(0, 10);
  const sums = { late: { count: 0, amount: 0 }, open: { count: 0, amount: 0 }, paid: { count: 0, amount: 0 } };
  for (const row of rows) {
    const heap = row.status === 'paid' ? 'paid'
      : !['sent', 'overdue', 'partially_paid'].includes(row.status ?? '') ? null
        : row.status === 'overdue' || (row.due_date && row.due_date.slice(0, 10) < today) ? 'late' : 'open';
    if (!heap) continue;
    sums[heap].count += 1; sums[heap].amount += Number(row.amount) || 0;
  }
  return sums;
}
