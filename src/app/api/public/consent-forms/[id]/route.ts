import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  deliverConsentParentConfirmationEmail,
  deliverConsentParentWhatsAppAck,
  deliverConsentStaffLeadNotification,
} from '@/lib/consent/lead-notifications';
import { upsertBookParent } from '@/lib/crm/contact-book';
import { reconcileLeadWithCrm, saveEnquiryChild } from '@/lib/crm/reconcile-lead';
import { logAudit } from '@/lib/audit/log';
import {
  hashConsentSubmissionIp,
  isConsentSubmissionThrottled,
  recordConsentSubmissionAttempt,
} from '@/lib/consent/submission-throttle';
import { loadReplies } from '@/lib/consent/reply-actions';
import { joinFormFamilies } from '@/lib/parents/form-families';
import { plainSearch, schoolTheyMeant } from '@/lib/consent/typed-school';
import { SMTP_FROM_EMAIL } from '@/config/brand';

export const dynamic = 'force-dynamic';

const SERVER_MANAGED_RESPONSE_KEYS = new Set([
  '_ip',
  'child_matches',
  'child_match_candidates',
  'submission_snapshot',
]);

function sanitizeSubmittedResponse(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeSubmittedResponse);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !SERVER_MANAGED_RESPONSE_KEYS.has(key))
      .map(([key, nested]) => [key, sanitizeSubmittedResponse(nested)]),
  );
}

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );
}

// GET /api/public/consent-forms/[id]
export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const sb = adminClient();
  const { data: form, error } = await sb
    .from('consent_forms')
    // consent_forms has no view_count column. Asking for it failed the SELECT with 42703, which
    // set `error` — so this route answered "Form not found or not public" for EVERY public
    // consent form. The view counter was never stored anywhere; dropping it restores the page.
    .select('id, title, body, form_type, due_date, schools(name)')
    .eq('id', id).eq('is_public', true).single();
  if (error || !form) return NextResponse.json({ error: 'Form not found or not public' }, { status: 404 });

  // Public DTO only — no school_id / internal counters beyond what's needed to render.
  return NextResponse.json({
    data: {
      id: form.id,
      title: form.title,
      body: form.body,
      form_type: form.form_type,
      due_date: form.due_date,
      schools: form.schools ? { name: (form.schools as any).name ?? null } : null,
    },
  });
}

// POST /api/public/consent-forms/[id]
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const sb = adminClient();

  const { data: form, error: formErr } = await sb
    .from('consent_forms')
    .select('id, title, school_id, form_type, is_public, due_date, schools(name, email)')
    .eq('id', id).single();

  if (formErr || !form || !form.is_public) {
    return NextResponse.json({ error: 'Form not found or no longer accepting submissions' }, { status: 404 });
  }
  if (form.due_date && new Date(form.due_date).getTime() < Date.now()) {
    return NextResponse.json({ error: 'This consent form deadline has passed.' }, { status: 410 });
  }

  // Privacy-preserving rate limiting — the raw address is never persisted.
  const clientIp = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  const ipHash = hashConsentSubmissionIp(clientIp);
  if (await isConsentSubmissionThrottled(sb as any, { formId: id, ipHash })) {
    return NextResponse.json({ error: 'Too many submissions. Please try again later.' }, { status: 429 });
  }
  await recordConsentSubmissionAttempt(sb as any, { formId: id, ipHash });

  const body = await req.json().catch(() => ({}));
  const { response_data: rawData = {}, child_current_school, email } = body;

  // Validate required fields
  if (!rawData.child_name?.trim()) {
    return NextResponse.json({ error: 'Child name is required' }, { status: 400 });
  }
  if (!rawData.parent_name?.trim()) {
    return NextResponse.json({ error: 'Parent/guardian name is required' }, { status: 400 });
  }
  if (!email?.trim() && !rawData.parent_email?.trim() && !rawData.parent_whatsapp?.trim()) {
    return NextResponse.json({ error: 'At least one contact method (email or WhatsApp) is required' }, { status: 400 });
  }
  if (rawData.parent_whatsapp) {
    const whatsappDigits = String(rawData.parent_whatsapp).replace(/\D/g, '');
    if (whatsappDigits.length !== 13) {
      return NextResponse.json({ error: 'WhatsApp number must contain exactly 13 digits, including country code.' }, { status: 400 });
    }
  }
  const submittedChildren = Array.isArray(rawData.children)
    ? rawData.children as Array<{ name?: string }>
    : [{ name: rawData.child_name as string }];
  const normalizedChildNames = submittedChildren
    .map((child) => String(child?.name ?? '').toLowerCase().replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (new Set(normalizedChildNames).size !== normalizedChildNames.length) {
    return NextResponse.json({ error: 'Each child may only appear once in a submission.' }, { status: 400 });
  }

  const response_data = sanitizeSubmittedResponse(rawData) as Record<string, any>;

  // Duplicate detection — same email + same child/sibling set + form within 30 days.
  // Allows a parent who registered Child #1 earlier to come back and submit Child #2 (a new sibling),
  // while blocking accidental re-submissions of children already recorded on this form.
  const parentEmail = (rawData.parent_email || email || '').trim().toLowerCase();
  const parentNumber = String(rawData.parent_whatsapp || '').trim();
  if ((parentEmail || parentNumber) && normalizedChildNames.length > 0) {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    // Looked for by the email and by the number: a parent may add the one they left out the first time.
    const lookFor = (column: string, value: string) => (sb as any).from('form_leads').select('id, submitted_at, email, response_data').eq('form_id', id).eq(column, value).gte('submitted_at', thirtyDaysAgo).order('submitted_at', { ascending: false }).limit(50);
    const found = await Promise.all([parentEmail ? lookFor('email', parentEmail) : null, parentNumber ? lookFor('response_data->>parent_whatsapp', parentNumber) : null]);
    // Somebody else's email on the same number is a different parent, so it is a new form.
    const existingForContact = [...new Map(found.flatMap((r) => r?.data ?? []).map((row: any) => [row.id, row])).values()].filter((row: any) => !parentEmail || !row.email || String(row.email).toLowerCase() === parentEmail) as any[];
    const alreadySubmittedNames = new Set<string>();
    for (const row of existingForContact ?? []) {
      const rd = (row?.response_data ?? {}) as Record<string, any>;
      const primary = String(rd.child_name ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
      if (primary) alreadySubmittedNames.add(primary);
      if (Array.isArray(rd.children)) {
        for (const c of rd.children) {
          const nm = String(c?.name ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
          if (nm) alreadySubmittedNames.add(nm);
        }
      }
    }
    const allSubmittedAlreadyPresent = normalizedChildNames.every((nm) => alreadySubmittedNames.has(nm));
    if (allSubmittedAlreadyPresent) {
      for (const row of existingForContact) {
        const rd = (row.response_data ?? {}) as Record<string, any>;
        const addEmail = parentEmail && !row.email && !rd.parent_email, addNumber = parentNumber && !rd.parent_whatsapp;
        if (!addEmail && !addNumber) continue;
        const { error } = await (sb as any).from('form_leads').update({ ...(addEmail && { email: parentEmail }), response_data: { ...rd, ...(addEmail && { parent_email: parentEmail }), ...(addNumber && { parent_whatsapp: parentNumber }) } }).eq('id', row.id);
        if (error) { console.error('[consent-submit] the added contact was not saved', error); return NextResponse.json({ error: 'We could not save that just now. Please try again.' }, { status: 500 }); }
      }
      return NextResponse.json({
        success: true,
        duplicate: true,
        message: `We already have a submission for ${normalizedChildNames.length > 1 ? 'these children' : 'this child'} from you. Our team will be in touch soon!`,
      });
    }
  }

  // ── The school the parent typed ──────────────────────────────────────────
  let matched_school_id: string | null = null;
  let matchedSchoolName: string | undefined;
  if (child_current_school?.trim()) {
    const { data: hits } = await sb.from('schools').select('id, name')
      .ilike('name', `%${plainSearch(String(child_current_school))}%`).not('is_deleted', 'is', true).order('name').limit(50);
    const meant = schoolTheyMeant<{ id: string; name: string }>(form.school_id, (hits ?? []) as Array<{ id: string; name: string }>);
    matched_school_id = meant?.id ?? null;
    matchedSchoolName = meant?.name;
  }

  // Match suggestions stay in form_lead_child_links only — never echo portal UUIDs
  // or matched student names back into response_data (avoids duplication + public export risk).
  const immutableSubmission = structuredClone(response_data);
  const enrichedResponseData = {
    ...response_data,
    submission_snapshot: immutableSubmission,
  };

  // ── Save form lead ────────────────────────────────────────────────────────
  const { data: lead, error: insertErr } = await (sb as any)
    .from('form_leads')
    .insert({
      form_id: id,
      school_id: form.school_id ?? null,
      matched_school_id,
      child_current_school: child_current_school?.trim() || null,
      email: parentEmail || null,
      response_data: enrichedResponseData,
      match_status:       'new_prospect',
    })
    .select()
    .single();

  if (insertErr) {
    if (insertErr.code === '23505') return NextResponse.json({ success: true, duplicate: true });
    console.error('Public consent submission insert failed', insertErr);
    return NextResponse.json({ error: 'We could not save the form just now. Please try again.' }, { status: 500 });
  }
  try {
    await logAudit(sb as any, {
      action: 'consent_submitted',
      resourceType: 'form_lead',
      resourceId: lead.id,
      newValue: [
        `Consent form submitted`,
        response_data.parent_name ? `by ${response_data.parent_name}` : null,
        response_data.child_name ? `for child: ${response_data.child_name}` : null,
        email ? `(${email})` : null,
      ].filter(Boolean).join(' '),
      newValues: {
        form_id: id,
        school_id: form.school_id,
        parent_name: response_data.parent_name ?? null,
        child_name: response_data.child_name ?? null,
        parent_email: email ?? null,
        viewer: 'Public consent form submission (anonymous visitor)',
      },
      ip: null,
      userAgent: req.headers.get('user-agent'),
    });
  } catch (error) {
    console.warn('[consent-submit] audit event will need reconciliation', { leadId: lead.id, error });
  }

  // One set of rules decides which learner a child is, here, at night and on the staff list.
  // Only a child we are certain about is joined; anything else waits for staff with the likely names.
  const lines = submittedChildren.length;
  let joined = 0;
  let looksLike: { name: string; className: string | null } | null = null;
  try {
    joined = (await joinFormFamilies(sb, lead.id)).joined;
    const { list } = await loadReplies(sb, { leadId: lead.id });
    looksLike = list.flatMap((c) => c.looksLike)[0] ?? null;
  } catch (error) {
    console.warn('[consent-submit] placing the family was left for the night job', { leadId: lead.id, error });
  }
  const needsReview = Boolean(looksLike);
  const autoMatched = joined >= lines;

  const schoolData = (form as any).schools as { name?: string; email?: string } | null;
  const schoolName  = schoolData?.name ?? 'Rillcod Technologies';
  const appUrl      = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '');
  const toEmail     = email?.trim();
  const isExistingParent = Boolean(response_data.is_existing_parent);
  const now         = new Date().toISOString();

  // Extract multi-child array (children[0] == legacy primary fields, already stored)
  const childrenArr = Array.isArray(response_data.children) && response_data.children.length > 1
    ? (response_data.children as Array<Record<string, string>>)
    : null;

  // Human-readable children list for messages e.g. "Ayo, Bisi and Chidi"
  function listChildNames(arr: Array<Record<string, string>> | null, primary: string): string {
    if (!arr || arr.length === 0) return primary || 'your child';
    const names = arr.map(c => c.name).filter(Boolean);
    if (names.length === 0) return primary || 'your child';
    if (names.length === 1) return names[0];
    return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  }
  const allChildrenDisplay = listChildNames(childrenArr, response_data.child_name);

  // ── CRM reconciliation (primary child / child 1) ──────────────────────────
  let contactId: string | null = null;
  let prospectId: string | null = null;
  try {
    const crmResult = await reconcileLeadWithCrm(sb, {
      parentName:       response_data.parent_name || 'Parent/Guardian',
      parentEmail:      response_data.parent_email || toEmail || '',
      parentWhatsapp:   response_data.parent_whatsapp || '',
      childName:        response_data.child_name,
      childAge:         response_data.child_age || '',
      childGender:      response_data.child_gender || undefined,
      childClass:       response_data.child_class || '',
      programCategory:  response_data.program_category || '',
      currentSchool:    child_current_school?.trim() || null,
      matchedSchoolId:  matched_school_id,
      schoolId:         form.school_id ?? null,
      schoolName,
      formId:           lead.id,
      formTitle:        form.title,
      referralSource:    response_data.referral_source,
      preferredSchedule: response_data.preferred_schedule,
      hearAboutUs:       response_data.hear_about_us,
      whatsappOptIn:       response_data.whatsapp_consent === true,
      marketingEmailOptIn: response_data.marketing_email_consent === true,
      priorCoding:       response_data.prior_coding,
      priorPlatform:     response_data.prior_platform,
      devices:           Array.isArray(response_data.devices) ? response_data.devices : undefined,
      learningGoal:      response_data.learning_goal,
      specialNotes:      response_data.special_notes,
    });
    contactId = crmResult.contactId;
    prospectId = crmResult.prospectId;
  } catch (error) {
    console.warn('[consent-submit] CRM reconciliation was deferred', { leadId: lead.id, error });
  }

  if (contactId || prospectId) {
    const { error: linkError } = await (sb as any).from('form_leads')
      .update({ contact_id: contactId, prospect_id: prospectId })
      .eq('id', lead.id);
    if (linkError) {
      console.warn('[consent-submit] CRM ids could not be attached to the response', {
        leadId: lead.id,
        error: linkError,
      });
    }
  }

  // ── Additional children (multi-child) → CRM entries ─────────────────────
  if (childrenArr) {
    for (const child of childrenArr.slice(1)) {
      if (!child.name?.trim()) continue;
      const cLabel =
        child.program === 'young_innovators' ? 'Young Innovators (PRY · Ages 5–10)' :
        child.program === 'teen_developers'  ? 'Teen Developers (SEC · Ages 11–19)' :
        child.program || null;

      // Add child to contact book children array
      try {
        await upsertBookParent(sb as any, {
          fullName: response_data.parent_name || 'Parent/Guardian',
          email: response_data.parent_email || toEmail || null,
          phone: response_data.parent_whatsapp || null,
          source: 'consent_form',
          childEntry: { name: child.name, age: child.age, gender: child.gender, class: child.class, program: cLabel, school: child.school },
        });
      } catch (error) {
        console.warn('[consent-submit] additional child contact metadata was not synchronized', {
          leadId: lead.id,
          childName: child.name,
          error,
        });
      }

      // Create / update prospective_students row for this child
      try {
        const pEmail = (response_data.parent_email || toEmail || '').trim().toLowerCase();
        const pPhone = (response_data.parent_whatsapp || '').replace(/\D/g, '') || null;
        await saveEnquiryChild(sb as any, {
          full_name:       child.name,
          email:           pEmail || `lead-${lead!.id}-${child.name.replace(/\s+/g, '-').toLowerCase()}@noemail.local`,
          age:             child.age ? parseInt(child.age, 10) : null,
          grade:           child.class || null,
          course_interest: cLabel,
          parent_name:     response_data.parent_name || 'Parent/Guardian',
          parent_email:    pEmail || null,
          parent_phone:    pPhone,
          school_id:       matched_school_id ?? form.school_id ?? null,
          school_name:     child.school || schoolName,
          gender:          child.gender || null,
          status:          'enquiry',
        });
      } catch (error) {
        console.warn('[consent-submit] additional prospective child was not synchronized', {
          leadId: lead.id,
          childName: child.name,
          error,
        });
      }
    }
  }

  // ── Parent confirmation email (SMTP — send first) ─────────────────────────
  let parentEmailDelivered = false;
  if (toEmail && toEmail.includes('@')) {
    try {
      await deliverConsentParentConfirmationEmail({
        toEmail,
        responseData: response_data,
        formTitle: form.title,
        schoolName,
        formType: form.form_type ?? 'general',
        appUrl,
        isExistingParent,
        childrenCount: childrenArr?.length,
        replyTo: SMTP_FROM_EMAIL,
      });
      parentEmailDelivered = true;
    } catch (error) {
      console.warn('[consent-submit] parent confirmation email was not delivered', { leadId: lead.id, error });
    }
  }

  // ── Staff email + in-app notifications ────────────────────────────────────
  try {
    const { data: matchedSchool } = matched_school_id
      ? await sb.from('schools').select('name').eq('id', matched_school_id).single()
      : { data: null };

    await deliverConsentStaffLeadNotification({
      admin: sb as any,
      schoolId: form.school_id,
      leadId: lead!.id,
      schoolName,
      formTitle: form.title,
      staffEmail: schoolData?.email,
      parentReplyEmail: toEmail,
      responseData: response_data,
      childDisplay: allChildrenDisplay,
      childrenArr,
      needsReview,
      isExistingParent,
      matchCandidateName: looksLike?.name,
      matchCandidateClass: looksLike?.className,
      autoMatched,
      childAge: response_data.child_age,
      childClass: response_data.child_class,
      programCategory: response_data.program_category,
      currentSchool: child_current_school?.trim() || undefined,
      matchedSchoolName: (matchedSchool as any)?.name ?? matchedSchoolName,
      appUrl,
    });
  } catch (error) {
    console.warn('[consent-submit] staff notification was not delivered', { leadId: lead.id, error });
  }

  // ── Immediate WhatsApp confirmation to parent ─────────────────────────────
  let parentWhatsAppDelivered = false;
  try {
    await deliverConsentParentWhatsAppAck({ responseData: response_data });
    parentWhatsAppDelivered = Boolean(response_data.parent_whatsapp && response_data.whatsapp_consent === true);
  } catch (error) {
    console.warn('[consent-submit] parent WhatsApp acknowledgement was not delivered', { leadId: lead.id, error });
  }

  // ── Staff follow-up task (CRM interaction) ────────────────────────────────
  try {
    const savedContactId = contactId;
    if (savedContactId) {
      const programme =
        response_data.program_category === 'young_innovators' ? 'Young Innovators' :
        response_data.program_category === 'teen_developers'  ? 'Teen Developers'  :
        response_data.program_category || 'coding programme';
      await (sb as any).from('crm_interactions').insert({
        contact_id:   savedContactId,
        contact_name: response_data.parent_name || 'Parent',
        contact_type: 'form_lead',
        type:         'task_followup',
        direction:    'internal',
        content:      `Follow-up task: Contact ${response_data.parent_name || 'parent'} about ${allChildrenDisplay}'s registration (${programme}${childrenArr ? ` · ${childrenArr.length} children` : ''}). Submitted: ${new Date().toLocaleDateString('en-GB')}`,
        created_at:   now,
      });
    }
  } catch (error) {
    console.warn('[consent-submit] CRM follow-up task was not created', { leadId: lead.id, error });
  }

  return NextResponse.json({
    success: true,
    id: lead?.id,
    matchPending: needsReview,
    delivery: {
      email: parentEmailDelivered,
      whatsapp: parentWhatsAppDelivered,
    },
  });
}
