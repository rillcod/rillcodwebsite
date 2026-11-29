import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

function admin() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );
}

// GET /api/parents/child-suggestions
// Returns candidate student matches for the logged-in parent based on their
// consent form lead data (child name, class, school they entered on the form).
export async function GET(_req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: profile } = await supabase
    .from('portal_users')
    .select('id, email, full_name, role, school_id')
    .eq('id', user.id).single();

  if (!profile || profile.role !== 'parent') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const sb = admin();

  const { data: existingLinks } = await (sb as any)
    .from('parent_student_links')
    .select('student_id')
    .eq('parent_id', profile.id);
  const alreadyLinked = (existingLinks ?? []).length > 0;

  // Siblings whose OWN record already names this parent. Independent of the consent
  // lead, which only ever lists the child(ren) written on the form — this is what
  // surfaces the rest of the family. Dry-run: suggest, never link behind the parent.
  const { linkParentSiblings } = await import('@/lib/parents/sibling-links');
  const rosterSiblings = await linkParentSiblings(sb as any, {
    parentId: profile.id,
    source: 'parents.childSuggestions.preview',
    dryRun: true,
  }).catch(() => null);

  // Deliberately `wouldLink` only (contact matches) — NOT `suggested`. A suggestion
  // there may be a surname coincidence, and showing it to a parent would disclose
  // another family's child by name. Surname candidates go to staff, who can check
  // them against school records.
  const rosterSuggestions = (rosterSiblings?.wouldLink ?? []).map((s) => ({
    id: s.portalUserId,
    full_name: s.fullName,
    section_class: null,
    school_name: null,
    score: 100,
    already_linked: false,
    linked_to_current_parent: false,
    matched_on: s.matchedOn,
    reason: 'This student record already lists your contact details.',
  })).filter((s) => s.id);

  // Find the parent's consent form lead(s) to get child info they entered
  const { data: leads } = await (sb as any)
    .from('form_leads')
    .select('id, response_data, child_current_school, matched_student_id')
    .or(`email.eq.${profile.email},response_data->>parent_email.eq.${profile.email}`)
    .order('submitted_at', { ascending: false })
    .limit(5);

  if (!leads || leads.length === 0) {
    return NextResponse.json({
      suggestions: rosterSuggestions,
      alreadyLinked,
      noLead: rosterSuggestions.length === 0,
    });
  }

  // Build search terms across ALL children listed on the parent's recent leads (including siblings)
  const submittedChildEntries: Array<{ name: string; klass: string; school: string; leadId: string }> = [];
  const seenSubmittedNames = new Set<string>();
  for (const leadRow of leads) {
    const rd = (leadRow.response_data ?? {}) as Record<string, any>;
    const fallbackSchool = String(leadRow.child_current_school || rd.child_current_school || '').trim();
    const multi = Array.isArray(rd.children) ? (rd.children as Array<Record<string, string>>) : [];
    if (multi.length > 0) {
      for (const entry of multi) {
        const nm = String(entry?.name ?? '').trim();
        const key = nm.toLowerCase();
        if (!nm || seenSubmittedNames.has(key)) continue;
        seenSubmittedNames.add(key);
        submittedChildEntries.push({
          name: nm,
          klass: String(entry?.class ?? '').trim(),
          school: String(entry?.school ?? fallbackSchool).trim(),
          leadId: leadRow.id,
        });
      }
    }
    const primaryName = String(rd.child_name ?? '').trim();
    if (primaryName && !seenSubmittedNames.has(primaryName.toLowerCase())) {
      seenSubmittedNames.add(primaryName.toLowerCase());
      submittedChildEntries.push({
        name: primaryName,
        klass: String(rd.child_class ?? '').trim(),
        school: fallbackSchool,
        leadId: leadRow.id,
      });
    }
  }

  const lead = leads[0];
  const primaryEntry = submittedChildEntries[0];
  const childName = primaryEntry?.name ?? '';
  const childClass = primaryEntry?.klass ?? '';
  const schoolName = primaryEntry?.school ?? '';

  if (submittedChildEntries.length === 0) {
    return NextResponse.json({
      suggestions: rosterSuggestions,
      alreadyLinked,
      noChildName: rosterSuggestions.length === 0,
    });
  }

  // Search students by first-name tokens across all submitted children/siblings
  const firstTokens = [...new Set(
    submittedChildEntries
      .map((entry) => entry.name.toLowerCase().split(/\s+/).filter((t) => t.length >= 2)[0])
      .filter(Boolean),
  )].slice(0, 5);

  const candidateBatches = await Promise.all(
    firstTokens.map((tok) =>
      (sb as any)
        .from('portal_users')
        .select('id, full_name, section_class, school_name, school_id')
        .eq('role', 'student')
        .ilike('full_name', `%${tok}%`)
        .limit(20),
    ),
  );
  const candidateMap = new Map<string, any>();
  for (const batch of candidateBatches) {
    for (const c of batch?.data ?? []) {
      if (c?.id && !candidateMap.has(c.id)) candidateMap.set(c.id, c);
    }
  }
  const candidates = [...candidateMap.values()];

  if (candidates.length === 0) {
    return NextResponse.json({ suggestions: rosterSuggestions, alreadyLinked, childName, childClass, leadId: lead.id });
  }

  // Score each candidate against the best-matching submitted child/sibling
  const candidatePortalIds = candidates.map((candidate: any) => candidate.id);
  const { data: studentRows } = await (sb as any)
    .from('students')
    .select('id, user_id')
    .in('user_id', candidatePortalIds);
  const studentRowByPortal = new Map((studentRows ?? []).map((row: any) => [row.user_id, row.id]));
  const candidateStudentRowIds = [...studentRowByPortal.values()] as string[];
  const { data: existingCandidateLinks } = candidateStudentRowIds.length
    ? await (sb as any).from('parent_student_links').select('student_id, parent_id').in('student_id', candidateStudentRowIds)
    : { data: [] };
  const linkedByStudentRow = new Map((existingCandidateLinks ?? []).map((link: any) => [link.student_id, link.parent_id]));

  const scored = candidates.map((c: any) => {
    const cn = (c.full_name ?? '').toLowerCase();
    let bestScore = 0;
    let bestLeadId = lead.id;
    for (const entry of submittedChildEntries) {
      let entryScore = 0;
      const parts = entry.name.toLowerCase().split(/\s+/).filter(Boolean);
      parts.forEach((t: string) => { if (cn.includes(t)) entryScore += 10; });
      if (cn === entry.name.toLowerCase()) entryScore += 30;
      if (entry.klass && c.section_class?.toLowerCase().includes(entry.klass.toLowerCase())) entryScore += 15;
      if (entry.school && c.school_name?.toLowerCase().includes(entry.school.toLowerCase())) entryScore += 10;
      if (entryScore > bestScore) {
        bestScore = entryScore;
        bestLeadId = entry.leadId;
      }
    }
    const studentRowId = studentRowByPortal.get(c.id);
    const linkedParentId = studentRowId ? linkedByStudentRow.get(studentRowId) : null;
    return {
      ...c,
      score: bestScore,
      lead_id: bestLeadId,
      already_linked: Boolean(linkedParentId),
      linked_to_current_parent: linkedParentId === profile.id,
    };
  }).filter((c: any) => c.score >= 10)
    .sort((a: any, b: any) => b.score - a.score)
    .slice(0, 6);

  // Roster (contact-matched) siblings rank above name-similarity guesses, and a
  // child already linked to this parent is never re-suggested.
  const seen = new Set(rosterSuggestions.map((s) => s.id));
  const leadSuggestions = scored
    .filter((c: any) => !c.linked_to_current_parent && !seen.has(c.id))
    .map((c: any) => ({
      id:           c.id,
      full_name:    c.full_name,
      section_class: c.section_class,
      school_name:  c.school_name,
      score:        c.score,
      lead_id:      c.lead_id,
      already_linked: c.already_linked,
      linked_to_current_parent: c.linked_to_current_parent,
      matched_on:   'name' as const,
      reason:       'Name matches a child on your consent form.',
    }));

  return NextResponse.json({
    suggestions: [...rosterSuggestions, ...leadSuggestions],
    alreadyLinked,
    childName,
    childClass,
    schoolName,
    leadId: lead.id,
  });
}

// POST /api/parents/child-suggestions
// 1. If the student record ALREADY carries this signed-in parent's verified email/phone
//    (`wouldLink` in linkParentSiblings), link the sibling directly (safe ownership match).
// 2. Otherwise (name-only similarity), record a pending staff review on the owned consent lead.
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: profile } = await supabase
    .from('portal_users')
    .select('id, email, full_name, phone, role')
    .eq('id', user.id).single();

  if (!profile || profile.role !== 'parent') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { student_portal_id, lead_id } = await req.json();
  if (!student_portal_id) return NextResponse.json({ error: 'student_portal_id is required' }, { status: 400 });

  const sb = admin();

  // Check if this candidate is a verified contact-matched sibling on the school roster.
  const { linkParentSiblings } = await import('@/lib/parents/sibling-links');
  const dryCheck = await linkParentSiblings(sb as any, {
    parentId: profile.id,
    source: 'parents.childSuggestions.confirmCheck',
    dryRun: true,
  }).catch(() => null);

  const contactMatchedSibling = (dryCheck?.wouldLink ?? []).find(
    (candidate) => candidate.portalUserId === student_portal_id,
  );
  if (contactMatchedSibling) {
    const { syncExplicitParentStudentLink } = await import('@/lib/parents/links');
    await syncExplicitParentStudentLink(sb as any, profile.id, contactMatchedSibling.studentRowId, {
      actorId: profile.id,
      source: 'parents.childSuggestions.confirmedContactSibling',
      parentVerified: true,
    });
    return NextResponse.json({
      success: true,
      linked: true,
      childName: contactMatchedSibling.fullName ?? null,
    });
  }

  if (!lead_id) return NextResponse.json({ error: 'lead_id is required for staff review' }, { status: 400 });
  const { data: ownedLead } = await (sb as any)
    .from('form_leads')
    .select('id, email, response_data')
    .eq('id', lead_id)
    .maybeSingle();
  const leadEmail = String(ownedLead?.email ?? ownedLead?.response_data?.parent_email ?? '').trim().toLowerCase();
  if (!ownedLead || !profile.email || leadEmail !== profile.email.trim().toLowerCase()) {
    return NextResponse.json({ error: 'This consent submission does not belong to your account.' }, { status: 403 });
  }
  const { error: updateError } = await (sb as any).from('form_leads').update({
    match_candidate_id: student_portal_id,
    match_status: 'pending_review',
    matched_student_id: null,
    matched_parent_id: null,
  }).eq('id', lead_id);
  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 });

  return NextResponse.json({ success: true, pending_review: true });
}
