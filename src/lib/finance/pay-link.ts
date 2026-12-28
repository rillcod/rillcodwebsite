import 'server-only';
import { feeLink, readFeeLink } from '@/lib/practice/link';
import { loadWhoPaid } from './load-who-paid';
import type { Payer, WhoPaidData } from './who-paid';

/** The family's own page for one learner and one term. No password: the link itself is signed. */
export const familyLink = (learnerId: string, term: string) => `${(process.env.NEXT_PUBLIC_APP_URL || 'https://www.rillcod.com').replace(/\/$/, '')}/fee/${feeLink(learnerId, term)}`;

export type FamilyFee = { page: WhoPaidData; one: Payer; paid: number; left: number };
export async function openFamilyLink(db: any, token: string): Promise<FamilyFee | null> {
  const said = readFeeLink(token);
  if (!said) return null;
  const { data, error } = await db.from('portal_users').select('id, school_id').eq('id', said.learnerId).eq('role', 'student').not('is_deleted', 'is', true).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.school_id) return null;
  const page = await loadWhoPaid(db, data.school_id, { wanted: said.term, role: 'admin', light: true });
  const one = page?.term.key === said.term ? page.classes.flatMap((c) => c.people).find((p) => p.id === said.learnerId) : null;
  if (!page || !one) return null;
  const paid = one.payments.reduce((n, p) => n + (p.amount ?? 0), 0);
  return { page, one, paid, left: Math.max(0, one.fee - paid) };
}
