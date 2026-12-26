import type { SupabaseClient } from '@supabase/supabase-js';
import { countNameMatches } from '@/lib/parent-claim/name-match';
import { completeParentClaim, type ClaimResult } from '@/lib/parent-claim/complete';
import { recordParentClaimAudit } from '@/lib/parent-claim/audit';
import { resolveConsentLeadMatch, submittedChildNameForIndex } from '@/lib/consent/resolve-consent-lead-match';
import { getExistingParentLink, resolveOrCreateStudentRowId } from '@/lib/parents/links';
import { joinFamilyByNumber } from '@/lib/parents/sibling-links';
import { phonesMatch } from '@/lib/crm/contact-book';

type AnySupabase = SupabaseClient<any>;

export type NumberCheck = {
  /** We already know this parent: the child is now linked and nothing else is asked. */
  linked: ClaimResult | null;
  /** The number typed is the one the class already holds for this child. */
  onFile: boolean;
};

type LeadRow = {
  id: string;
  email: string | null;
  response_data: Record<string, unknown> | null;
};

const text = (value: unknown) => String(value ?? '').trim();
const last9 = (phone: string) => phone.replace(/\D/g, '').slice(-9);

/** Which child on the form is this learner? A shared surname alone (a brother or sister) is not enough. */
export function childSlotOnForm(responseData: Record<string, unknown> | null, learnerName: string): number {
  const rd = responseData ?? {};
  const slots = Array.isArray(rd.children) && rd.children.length > 0 ? rd.children.length : 1;
  for (let i = 0; i < slots; i++) {
    const { matched, needed } = countNameMatches(submittedChildNameForIndex(rd, i), learnerName);
    if (needed > 0 && matched >= needed) return i;
  }
  return -1;
}

/**
 * The first and often the only question a parent is asked: their phone number.
 *
 * A number a learner typed in class is a good first record, but nobody has confirmed
 * it. The parent confirms it by typing it here while holding the child's card. When
 * the same number is on a consent form for this child, or belongs to a parent we already
 * have in the same family, the family has already told us who they are,
 * so the link is made and no more is asked. Otherwise the caller asks for the rest once.
 */
export async function confirmParentNumber(
  admin: AnySupabase,
  studentId: string,
  phone: string,
): Promise<NumberCheck> {
  const [{ data: learner }, rowId] = await Promise.all([
    admin.from('portal_users').select('full_name, school_id').eq('id', studentId).maybeSingle(),
    resolveOrCreateStudentRowId(admin, studentId),
  ]);
  if (!learner || !rowId) return { linked: null, onFile: false };

  // Another parent holds this child: the full form gives the right message.
  if (await getExistingParentLink(admin, rowId)) return { linked: null, onFile: false };

  const { data: record } = await admin.from('students').select('parent_phone').eq('id', rowId).maybeSingle();
  const onFile = phonesMatch(record?.parent_phone, phone);

  const fromForm = await linkFromConsentForm(admin, studentId, text(learner.full_name), learner.school_id, phone);
  if (fromForm) return { linked: fromForm, onFile: true };

  const family = await joinFamilyByNumber(admin, {
    studentRowId: rowId,
    studentName: text(learner.full_name),
    schoolId: learner.school_id,
    phone,
    numberIsTheirs: onFile,
    source: 'parent-claim.known-number',
  });
  if (family) {
    await recordParentClaimAudit(admin as any, {
      studentId, parentId: family.parentId, email: family.email ?? '', phone,
      action: 'linked', note: 'Parent already known: the number is their own and this child is in the same family.',
    });
    return { linked: { ok: true, parentId: family.parentId, childName: learner.full_name }, onFile: true };
  }

  return { linked: null, onFile };
}

async function linkFromConsentForm(
  admin: AnySupabase,
  studentId: string,
  learnerName: string,
  schoolId: string | null,
  phone: string,
): Promise<ClaimResult | null> {
  if (!schoolId || !learnerName) return null;
  const { data, error } = await admin
    .from('form_leads')
    .select('id, email, response_data')
    .or(`school_id.eq.${schoolId},matched_school_id.eq.${schoolId}`)
    .ilike('response_data->>parent_whatsapp', `%${last9(phone)}`)
    .order('submitted_at', { ascending: false, nullsFirst: false })
    .limit(10);
  if (error) {
    console.warn('[parent-claim/number] consent lookup failed:', error.message);
    return null;
  }

  for (const lead of (data ?? []) as LeadRow[]) {
    const rd = lead.response_data ?? {};
    if (!phonesMatch(text(rd.parent_whatsapp), phone)) continue;
    const childIndex = childSlotOnForm(rd, learnerName);
    if (childIndex < 0) continue;

    // A slot staff already gave to another learner stays theirs.
    const { data: taken } = await admin
      .from('form_lead_child_links')
      .select('student_portal_user_id, status')
      .eq('lead_id', lead.id)
      .eq('child_index', childIndex)
      .maybeSingle();
    if (taken && taken.student_portal_user_id !== studentId && ['approved', 'onboarded'].includes(taken.status)) continue;

    const match = await resolveConsentLeadMatch(admin, {
      leadId: lead.id, studentPortalUserId: studentId, childIndex,
      source: 'auto', parentMatch: true, confidence: 'high',
    });
    if (!match.ok) continue;

    if (match.parentPortalId) {
      await recordParentClaimAudit(admin as any, {
        studentId, parentId: match.parentPortalId, email: text(rd.parent_email) || lead.email || '', phone,
        action: 'linked', note: 'Parent already known: number matched their consent form for this child.',
      });
      return { ok: true, parentId: match.parentPortalId, childName: learnerName };
    }

    // The form has everything but no account was made yet. Finish it with those details.
    const email = (text(rd.parent_email) || text(lead.email)).toLowerCase();
    const child = Array.isArray(rd.children) ? (rd.children[childIndex] as Record<string, unknown> | undefined) : undefined;
    if (!email || !text(rd.parent_name)) return null;
    const made = await completeParentClaim(admin as any, studentId, {
      fullName: text(rd.parent_name), email, phone, relationship: 'Guardian',
      childGender: text(child?.gender ?? rd.child_gender).toLowerCase() || null,
      childAge: text(child?.age ?? rd.child_age) || null,
      whatsappOptIn: true,
    });
    return made.ok ? made : null;
  }
  return null;
}
