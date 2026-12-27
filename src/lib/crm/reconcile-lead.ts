import type { SupabaseClient } from '@supabase/supabase-js';
import { upsertBookParent, resolveCanonicalCrmContactId, promoteBookLeadToPortalIfLinked } from '@/lib/crm/contact-book';
import { insertCrmInteraction, upsertCrmPipeline } from '@/lib/crm/pipeline';
import { crmContactTypeFromRole, normalizeCrmStage } from '@/lib/crm/stages';
import { sameChild } from '@/lib/consent/child-on-form';
import { fillBlanks } from '@/lib/crm/first-answer';
import { resolveParentCrmStatus } from '@/lib/crm/resolve-parent-stage';

type AnySupabase = SupabaseClient<any>;

export interface ReconcileResult {
  /** Canonical id for crm_* activity (portal preferred). */
  contactId: string | null;
  bookId: string | null;
  prospectId: string | null;
}

export interface ReconcileLeadParams {
  parentName: string; parentEmail: string; parentWhatsapp: string;
  childName: string; childAge: string; childClass: string;
  childGender?: string; childDob?: string; whatsappOptIn?: boolean; marketingEmailOptIn?: boolean;
  programCategory: string; currentSchool: string | null;
  matchedSchoolId: string | null; schoolId: string | null; schoolName: string;
  formId: string; formTitle: string;
  referralSource?: string; preferredSchedule?: string; hearAboutUs?: string;
  priorCoding?: string; priorPlatform?: string; devices?: string[];
  learningGoal?: string; specialNotes?: string;
  stage?: string;
  /** The learner this child is, when we already know */
  learnerId?: string;
}

/** One enquiry for each child of a parent. A second form fills gaps and never replaces the first. */
export async function saveEnquiryChild(sb: AnySupabase, child: Record<string, unknown> & { full_name: string; parent_email: string | null; school_id: string | null }): Promise<string | null> {
  const now = new Date().toISOString();
  if (child.parent_email && child.full_name.trim()) {
    const { data } = await sb.from('prospective_students').select('*').eq('parent_email', child.parent_email).order('created_at', { ascending: true });
    const known = ((data ?? []) as Record<string, any>[]).filter((p) => !child.school_id || !p.school_id || p.school_id === child.school_id);
    const exact = known.filter((p) => String(p.full_name ?? '').trim().toLowerCase() === child.full_name.trim().toLowerCase());
    const like = exact.length ? exact : known.filter((p) => sameChild(child.full_name, p.full_name));
    // The oldest exact one was first. Two children who only look alike are left apart.
    const first = exact[0] ?? (like.length === 1 ? like[0] : null);
    if (first) {
      const { fill } = fillBlanks(first, child);
      await sb.from('prospective_students').update({ ...fill, updated_at: now }).eq('id', first.id);
      return first.id;
    }
  }
  const { data } = await sb.from('prospective_students').insert({ ...child, updated_at: now, created_at: now, is_active: true, is_deleted: false }).select('id').single();
  return data?.id ?? null;
}

/**
 * Mine a lead into CRM: upsert parent into customer_contact_book (intake),
 * child into prospective_students, and write pipeline/interaction onto the
 * *canonical* contact id (portal parent if email matches, else book).
 */
export async function reconcileLeadWithCrm(sb: AnySupabase, params: ReconcileLeadParams): Promise<ReconcileResult> {
  const {
    parentName, parentEmail, parentWhatsapp, childName, childAge, childClass,
    childGender, childDob, whatsappOptIn, marketingEmailOptIn,
    programCategory, currentSchool, matchedSchoolId, schoolId, schoolName,
    formId, formTitle, referralSource, preferredSchedule, hearAboutUs,
    priorCoding, priorPlatform, devices, learningGoal, specialNotes,
    stage,
  } = params;

  const courseLabel =
    programCategory === 'young_innovators' ? 'Young Innovators (PRY · Ages 5–10)' :
    programCategory === 'teen_developers'  ? 'Teen Developers (SEC · Ages 11–19)' :
    programCategory || null;

  let bookId: string | null = null;
  let contactId: string | null = null;
  let prospectId: string | null = null;

  const parentStatus = await resolveParentCrmStatus(sb, {
    email: parentEmail,
    phone: parentWhatsapp,
  });

  // ── 1. customer_contact_book (intake SoT) ─────────────────────────────────
  try {
    bookId = await upsertBookParent(sb, {
      fullName: parentName,
      email: parentEmail,
      phone: parentWhatsapp,
      schoolName,
      source: 'consent_form',
      lastChannel: 'consent_form',
      role: parentStatus.isKnownParent ? 'parent' : undefined,
      userId: parentStatus.portalParentId,
      formId,
      formTitle,
      childEntry: {
        name: childName, learner_id: params.learnerId, age: childAge, class: childClass, program: courseLabel, school: currentSchool,
        gender: childGender || undefined, date_of_birth: childDob || undefined,
      },
      extraMeta: {
        ...(whatsappOptIn ? { whatsapp_opt_in: true } : {}),
        ...(marketingEmailOptIn ? { marketing_email_opt_in: true } : {}),
        is_known_parent: parentStatus.isKnownParent,
        linked_child_count: parentStatus.linkedChildCount,
        portal_parent_id: parentStatus.portalParentId,
      },
    });
  } catch { /* non-fatal */ }

  // ── 2. Canonical CRM contact (portal preferred) ──────────────────────────
  try {
    const canonical = await resolveCanonicalCrmContactId(sb, {
      email: parentEmail,
      phone: parentWhatsapp,
      bookId,
    });
    contactId = canonical.contactId;
    if (!bookId) bookId = canonical.bookId;
    if (parentStatus.portalParentId) contactId = parentStatus.portalParentId;
  } catch { /* non-fatal */ }

  // ── 3. prospective_students (child) ──────────────────────────────────────
  try {
    const email = parentEmail?.trim() || null;
    const phone = parentWhatsapp?.replace(/\D/g, '') || null;
    const assessmentLines: string[] = [];
    if (priorCoding)    assessmentLines.push(`Prior coding: ${priorCoding}${priorPlatform ? ` (${priorPlatform})` : ''}`);
    if (devices?.length) assessmentLines.push(`Devices: ${devices.join(', ')}`);
    if (learningGoal)   assessmentLines.push(`Goal: ${learningGoal}`);
    if (specialNotes)   assessmentLines.push(`Notes: ${specialNotes}`);
    const notesText = [`From consent form: "${formTitle}"`, ...assessmentLines].join('\n');

    const prospectPayload = {
      full_name: childName, email: email ?? `lead-${formId}@noemail.local`,
      age: childAge ? parseInt(childAge, 10) : null,
      gender: childGender || null,
      grade: childClass || null,
      course_interest: courseLabel, parent_name: parentName,
      parent_email: email, parent_phone: phone,
      school_id: matchedSchoolId ?? schoolId ?? null,
      school_name: currentSchool ?? schoolName,
      hear_about_us: hearAboutUs ?? referralSource ?? null,
      preferred_schedule: preferredSchedule ?? null,
      notes: notesText,
      status: 'enquiry',
    };
    prospectId = await saveEnquiryChild(sb, prospectPayload);
  } catch { /* non-fatal */ }

  // ── 4. Pipeline + interaction on ONE canonical contact ────────────────────
  if (contactId) {
    const contactType = parentStatus.isKnownParent
      ? 'parent'
      : crmContactTypeFromRole(contactId === bookId ? 'form_lead' : 'parent');
    const pipelineStage = stage ? normalizeCrmStage(stage) : parentStatus.pipelineStage;
    const content =
      `Submitted public form: "${formTitle}". Child: ${childName}${childGender ? ` (${childGender})` : ''}, Age ${childAge}, Class ${childClass}. Programme: ${courseLabel ?? 'not specified'}.`;
    try {
      await upsertCrmPipeline(sb, {
        contactId,
        contactName: parentName,
        contactType,
        stage: pipelineStage,
        promoteOnly: true,
      });
    } catch { /* non-fatal */ }
    try {
      await insertCrmInteraction(sb, {
        contactId,
        contactName: parentName,
        contactType,
        type: 'form_submission',
        direction: 'inbound',
        content,
      });
    } catch { /* non-fatal */ }
  }

  // ── 5. If portal parent already exists, move any book-keyed CRM onto it ───
  if (bookId) {
    try {
      const promo = await promoteBookLeadToPortalIfLinked(sb, {
        bookId,
        email: parentEmail,
        phone: parentWhatsapp,
      });
      if (promo.portalId) contactId = promo.portalId;
    } catch { /* non-fatal */ }
  }

  return { contactId, bookId, prospectId };
}
