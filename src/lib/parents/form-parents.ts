import type { SupabaseClient } from '@supabase/supabase-js';
import { childSlotOnForm } from '@/lib/parent-claim/confirm-number';
import type { FamilyOption } from '@/lib/parents/sibling-links';
import { submittedChildNameForIndex } from '@/lib/consent/resolve-consent-lead-match';
import { allRows, fetchRowsByIds } from '@/lib/supabase/fetch-all-rows';

export type FormLead = { email: string | null; response_data: Record<string, unknown> | null };
export type FormParent = { id: string; full_name: string | null; email: string | null };

const emailOf = (lead: FormLead) => String(lead.response_data?.parent_email ?? lead.email ?? '').trim().toLowerCase();

/**
 * Parents who named one of these learners on a consent form and have an account, but were
 * never joined to the child, so their account opens empty. The form is public, so it stays
 * a question for staff. A form that could mean two learners asks nothing.
 */
export function formParentOptions(
  learners: Array<{ id: string; full_name: string | null }>,
  leads: FormLead[],
  parents: FormParent[],
): Map<string, FamilyOption[]> {
  const byEmail = new Map(parents.map((p) => [String(p.email ?? '').trim().toLowerCase(), p]));
  const out = new Map<string, FamilyOption[]>();
  for (const lead of leads) {
    const parent = byEmail.get(emailOf(lead));
    if (!parent) continue;
    const named = learners
      .map((l) => ({ l, slot: childSlotOnForm(lead.response_data, l.full_name ?? '') }))
      .filter((m) => m.slot >= 0);
    for (const slot of new Set(named.map((m) => m.slot))) {
      const same = named.filter((m) => m.slot === slot);
      if (same.length !== 1) continue;
      const id = same[0].l.id;
      const options = out.get(id) ?? [];
      if (options.some((o) => o.parentId === parent.id)) continue;
      options.push({
        parentId: parent.id,
        parentName: (parent.full_name ?? '').trim() || 'this parent',
        siblingName: '',
        formName: submittedChildNameForIndex(lead.response_data ?? {}, slot),
      });
      out.set(id, options);
    }
  }
  return out;
}

export async function formParentOptionsFor(
  admin: SupabaseClient<any>,
  schoolId: string,
  learners: Array<{ id: string; full_name: string | null }>,
): Promise<Map<string, FamilyOption[]>> {
  const { data, error } = await allRows(admin.from('form_leads').select('email, response_data')
    .eq('school_id', schoolId).order('submitted_at', { ascending: false }));
  if (error) throw new Error(error.message);
  const leads = (data ?? []) as FormLead[];
  const emails = [...new Set(leads.map(emailOf).filter(Boolean))];
  if (emails.length === 0) return new Map();
  const { data: parents } = await fetchRowsByIds<FormParent>(emails, (batch) =>
    admin.from('portal_users').select('id, full_name, email').in('email', batch).eq('role', 'parent').eq('is_active', true).neq('is_deleted', true));
  return formParentOptions(learners, leads, parents);
}
