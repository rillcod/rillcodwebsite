import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sumInvoices } from './school-invoices';

describe('money from schools on the overview', () => {
  it('puts each invoice in one heap, and leaves out drafts and cancelled ones', () => {
    const row = (status: string, due_date: string | null, amount: number | string = 100) => ({ status, due_date, amount });
    expect(sumInvoices([row('paid', '2026-01-01', '250.50'), row('overdue', '2027-01-01'), row('sent', '2026-12-30'), row('sent', '2026-12-31'), row('partially_paid', null), row('cancelled', '2026-01-01'), row('draft', null)], new Date('2026-12-31T10:00:00Z')))
      .toEqual({ late: { count: 2, amount: 200 }, open: { count: 2, amount: 200 }, paid: { count: 1, amount: 250.5 } });
  });
  it('takes fees from the one place, never from a share worked out on its own', () => {
    expect(readFileSync('src/app/api/dashboard/stats/route.ts', 'utf8')).not.toMatch(/commission|partnerSchoolStats/);
    for (const file of ['src/components/dashboard/SchoolMoneyCard.tsx', 'src/components/finance/who-paid/PaymentsWatch.tsx']) expect(readFileSync(file, 'utf8')).toContain('readWatched');
  });
});
