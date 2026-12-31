import type { Claim } from '@/lib/finance/who-paid';
import { isOpen } from '@/lib/feedback/words';
import { allRows } from '@/lib/supabase/fetch-all-rows';

/** One thing waiting for the office: what it is, who it is about, and the page where it is answered. */
export type Waiting = { key: string; kind: 'money' | 'people' | 'reply'; count: number; says: string; names: string[]; href: string };
export type Attention = { waiting: Waiting[]; /** What could not be read, so an empty list is never called clear by mistake. */ unread: string[] };

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const list = (names: unknown[]) => [...new Set(names.map((n) => String(n ?? '').trim()).filter(Boolean))];

/** Families who say they paid, still waiting for a yes or a no. A claim that was agreed is already a payment on the list. */
export function claimsWaiting(pricing: ReadonlyArray<{ school_id: string; payload: unknown }>, lists: ReadonlyArray<{ school_id: string; payload: unknown }>) {
  const paid = new Map<string, string>();
  for (const l of lists) paid.set(l.school_id, (paid.get(l.school_id) ?? '') + JSON.stringify(l.payload ?? ''));
  return pricing.flatMap((r) => {
    const claims = ((r.payload as { claims?: Claim[] } | null)?.claims ?? []).filter((c) => c?.uid && !c.no && !paid.get(r.school_id)?.includes(c.uid));
    return claims.length ? [{ school: r.school_id, terms: [...new Set(claims.map((c) => c.term))], count: claims.length }] : [];
  });
}

export async function loadAttention(db: any, today = new Date().toISOString().slice(0, 10)): Promise<Attention> {
  const unread: string[] = [];
  const read = async (what: string, query: any): Promise<any[]> => {
    const { data, error } = await allRows<any>(query);
    if (!error) return data ?? [];
    console.error('[attention]', what, error.message);
    unread.push(what);
    return [];
  };
  const records = (kind: string) => db.from('finance_workspace_records').select('id, school_id, payload').eq('kind', kind).is('deleted_at', null);
  const [transfers, proofs, pricing, invoices, learners, schools, enquiries, teachers, joined, cases, feedback] = await Promise.all([
    read('payments', db.from('payment_transactions').select('id, portal_users!payment_transactions_portal_user_id_fkey(full_name), schools(name)').in('payment_status', ['pending', 'processing', 'submitted'])),
    read('receipts', db.from('invoice_payment_proofs').select('id, invoices(schools(name), portal_users!invoices_portal_user_id_fkey(full_name))').not('status', 'in', '(approved,rejected)')),
    read('payments families told us about', records('sbs_pricing').not('payload->claims', 'is', null)),
    read('school invoices', db.from('invoices').select('id, status, due_date, schools(name)').not('school_id', 'is', null).in('status', ['sent', 'overdue', 'partially_paid']).lt('due_date', today)),
    read('new learners', db.from('students').select('id, full_name, name').eq('status', 'pending').neq('is_deleted', true)),
    read('new schools', db.from('schools').select('id, name').eq('status', 'pending').neq('is_deleted', true)),
    read('sign-ups', db.from('prospective_students').select('id, full_name').eq('status', 'pending').eq('is_active', false).neq('is_deleted', true)),
    read('teachers', db.from('portal_users').select('id, full_name, school_id').eq('role', 'teacher').eq('is_active', true).neq('is_deleted', true)),
    read('teachers', db.from('teacher_schools').select('id, teacher_id')),
    read('help requests', db.from('communication_cases').select('id, requester_name, requester_email').not('status', 'in', '(resolved,closed)').order('created_at')),
    read('feedback', db.from('feedback').select('id, status, user_id, portal_users!feedback_user_id_fkey(full_name)').order('created_at')),
  ]);
  const claims = pricing.length ? claimsWaiting(pricing, await read('payment lists', records('sbs_register').in('school_id', pricing.map((r) => r.school_id)))) : [];
  const nameOf = new Map<string, string>();
  if (claims.length) for (const s of await read('school names', db.from('schools').select('id, name').in('id', claims.map((c) => c.school)))) nameOf.set(s.id, s.name);

  const hasSchool = new Set(joined.map((j) => j.teacher_id));
  const loose = unread.includes('teachers') ? [] : teachers.filter((t) => !t.school_id && !hasSchool.has(t.id));
  const messages = feedback.filter((f) => isOpen(f.status));
  const people = [...schools.map((s) => s.name), ...learners.map((s) => s.full_name || s.name), ...enquiries.map((s) => s.full_name)];
  const n = { pay: transfers.length + proofs.length, claims: claims.reduce((sum, c) => sum + c.count, 0) };
  const newOnes = [schools.length && many(schools.length, 'school', 'schools'), learners.length + enquiries.length && many(learners.length + enquiries.length, 'learner', 'learners')].filter(Boolean).join(' and ');

  const waiting: Waiting[] = [
    { key: 'payments', kind: 'money', count: n.pay, says: `${many(n.pay, 'payment', 'payments')} to check`, names: list([...transfers.map((t) => t.portal_users?.full_name ?? t.schools?.name), ...proofs.map((p) => p.invoices?.schools?.name ?? p.invoices?.portal_users?.full_name)]), href: transfers.length ? '/dashboard/approvals' : '/dashboard/finance?workspace=invoices&ops=invoices' },
    ...claims.map((c): Waiting => ({ key: `claims-${c.school}`, kind: 'money', count: c.count, says: `${many(c.count, 'family says', 'families say')} they paid`, names: list([nameOf.get(c.school)]), href: `/dashboard/finance?workspace=paid&school=${c.school}${c.terms.length === 1 ? `&term=${encodeURIComponent(c.terms[0])}` : ''}` })),
    { key: 'invoices', kind: 'money', count: invoices.length, says: `${many(invoices.length, 'school invoice', 'school invoices')} past the pay-by day`, names: list(invoices.map((i) => i.schools?.name)), href: '/dashboard/finance?workspace=invoices&ops=invoices' },
    { key: 'approvals', kind: 'people', count: people.length, says: `${newOnes} waiting for a yes`, names: list(people), href: '/dashboard/approvals' },
    { key: 'teachers', kind: 'people', count: loose.length, says: `${many(loose.length, 'teacher has', 'teachers have')} no school yet`, names: list(loose.map((t) => t.full_name)), href: '/dashboard/teachers' },
    { key: 'cases', kind: 'reply', count: cases.length, says: `${many(cases.length, 'help request', 'help requests')} to answer`, names: list(cases.map((c) => c.requester_name || c.requester_email)), href: '/dashboard/office?workspace=cases' },
    { key: 'feedback', kind: 'reply', count: messages.length, says: `${many(messages.length, 'message', 'messages')} from people to answer`, names: list(messages.map((f) => f.portal_users?.full_name)), href: '/dashboard/office?workspace=feedback' },
  ];
  return { waiting: waiting.filter((w) => w.count > 0), unread: [...new Set(unread)] };
}
