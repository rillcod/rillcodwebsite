import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient as createServerClient } from '@/lib/supabase/server';
import { resolveStudentFromCode } from '@/lib/parent-claim/resolve';
import { resolveAndGuardChild, completeParentClaim } from '@/lib/parent-claim/complete';
import { getStudentRecordGaps, validateParentSuppliedRecordGaps } from '@/lib/parent-claim/record-enrichment';
import { recordParentClaimAudit } from '@/lib/parent-claim/audit';
import { requireActiveParent } from '@/lib/parents/access';
import { getExistingParentLink, resolveOrCreateStudentRowId } from '@/lib/parents/links';
import { checkCustomRateLimit, getClientIp } from '@/proxies/rateLimit.proxy';
import { RateLimitError } from '@/lib/errors';
import { resolveReportClassIdentity } from '@/lib/reports/class-identity';
import { formatAccessCardCodeDisplay } from '@/lib/access-card-code';

export const dynamic = 'force-dynamic';

function maskFullNameForPreview(fullName: string | null | undefined): string {
  const parts = String(fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Student';
  if (parts.length === 1) return parts[0];
  const first = parts[0];
  const surnameInitial = parts[parts.length - 1][0]?.toUpperCase();
  return surnameInitial ? `${first} ${surnameInitial}.` : first;
}

/**
 * GET /api/parent-claim/session-link?code=RC-...
 * Safe student preview + logged-in parent session detection so:
 * 1. Standalone /parent-claim and /dashboard/my-children confirm the student card before linking.
 * 2. Signed-in parents can link a second/third child (sibling) in 1 tap without re-typing OTP details.
 */
export async function GET(request: NextRequest) {
  try {
    await checkCustomRateLimit({ key: `parent-preview:${getClientIp(request as any)}`, max: 30, window: 60 });
  } catch (err) {
    if (err instanceof RateLimitError) {
      return NextResponse.json({ error: 'Too many lookups. Please wait a moment and try again.' }, { status: 429 });
    }
  }

  const rawCode = request.nextUrl.searchParams.get('code')?.trim() ?? '';
  if (!rawCode) {
    return NextResponse.json({ found: false, error: 'Please type the number on the card.' }, { status: 400 });
  }

  const admin = createAdminClient();
  const studentId = await resolveStudentFromCode(admin, rawCode);
  if (!studentId) {
    return NextResponse.json({ found: false, error: 'We did not find that number. Please look at the card and type it again.' }, { status: 404 });
  }

  const [{ data: childPU }, recordGaps, studentRowId] = await Promise.all([
    admin
      .from('portal_users')
      .select('id, full_name, school_id, school_name, grade, section_class')
      .eq('id', studentId)
      .maybeSingle(),
    getStudentRecordGaps(admin, studentId),
    resolveOrCreateStudentRowId(admin as any, studentId).catch(() => null),
  ]);

  if (!childPU) {
    return NextResponse.json({ found: false, error: 'Student record not found.' }, { status: 404 });
  }

  const existingLink = studentRowId ? await getExistingParentLink(admin as any, studentRowId).catch(() => null) : null;

  let loggedInParent: {
    id: string;
    fullName: string;
    email: string;
    phone: string | null;
    alreadyLinkedToChild: boolean;
  } | null = null;

  try {
    const supabase = await createServerClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (user?.id) {
      const { data: parentRow } = await admin
        .from('portal_users')
        .select('id, role, is_active, full_name, email, phone')
        .eq('id', user.id)
        .maybeSingle();
      if (parentRow && parentRow.role === 'parent' && parentRow.is_active !== false && parentRow.email) {
        loggedInParent = {
          id: parentRow.id,
          fullName: parentRow.full_name || 'Parent',
          email: parentRow.email,
          phone: parentRow.phone || null,
          alreadyLinkedToChild: existingLink?.parentId === parentRow.id,
        };
      }
    }
  } catch {
    loggedInParent = null;
  }

  const alreadyLinkedToOtherParent = Boolean(
    existingLink?.parentId && (!loggedInParent || existingLink.parentId !== loggedInParent.id),
  );

  const identity = resolveReportClassIdentity({
    studentGrade: childPU.grade,
    sectionClass: childPU.section_class,
  });
  const displayName = loggedInParent?.alreadyLinkedToChild
    ? (childPU.full_name || 'Student')
    : maskFullNameForPreview(childPU.full_name);

  return NextResponse.json(
    {
      found: true,
      code: formatAccessCardCodeDisplay(rawCode) || rawCode.toUpperCase(),
      student: {
        displayName,
        schoolName: childPU.school_name || null,
        classLabel: identity.combinedLabel !== '—' ? identity.combinedLabel : null,
        hasSchool: Boolean(childPU.school_id),
      },
      recordGaps,
      alreadyLinkedToOtherParent,
      loggedInParent,
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}

/**
 * POST /api/parent-claim/session-link
 * Authenticated 1-tap sibling / child claim for an already signed-in parent holding the child's RC code.
 */
export async function POST(request: NextRequest) {
  try {
    await checkCustomRateLimit({ key: `parent-session-link:${getClientIp(request as any)}`, max: 12, window: 60 });
  } catch (err) {
    if (err instanceof RateLimitError) {
      return NextResponse.json({ error: 'Too many attempts. Please wait a moment and try again.' }, { status: 429 });
    }
    return NextResponse.json({ error: 'Linking is temporarily unavailable. Please try again.' }, { status: 503 });
  }

  const supabase = await createServerClient();
  const admin = createAdminClient();
  const guardParent = await requireActiveParent(supabase, admin as any);
  if (!guardParent.ok) {
    return NextResponse.json({ error: guardParent.error, code: guardParent.code }, { status: guardParent.status });
  }

  const { profile } = guardParent;
  const { data: parentRow } = await admin
    .from('portal_users')
    .select('id, full_name, email, phone')
    .eq('id', profile.id)
    .maybeSingle();

  const email = String(parentRow?.email ?? profile.email ?? '').trim().toLowerCase();
  if (!email) {
    return NextResponse.json({ error: 'Your parent account needs a valid email address before linking.' }, { status: 400 });
  }

  const body = await request.json().catch(() => ({}));
  const code = String(body.code ?? '').trim().toUpperCase();
  const relationship = String(body.relationship ?? 'Guardian').trim() || 'Guardian';
  const suppliedPhone = String(body.phone ?? '').trim();
  const phone = suppliedPhone || (parentRow?.phone ? String(parentRow.phone).trim() : null);
  const fullName = String(parentRow?.full_name ?? profile.full_name ?? body.fullName ?? '').trim() || 'Parent';
  const childGender = String(body.childGender ?? '').trim() || null;
  const childAge = String(body.childAge ?? '').trim() || null;
  const childDob = String(body.childDob ?? '').trim() || null;
  const whatsappOptIn = body.whatsappOptIn !== false;

  if (!code) {
    return NextResponse.json({ error: 'Please type the number on the card.' }, { status: 400 });
  }

  const { isValidParentRelationship, PARENT_RELATIONSHIP_REQUIRED_MSG } = await import('@/lib/parents/contact');
  if (!isValidParentRelationship(relationship)) {
    return NextResponse.json({ error: PARENT_RELATIONSHIP_REQUIRED_MSG }, { status: 400 });
  }

  const childGuard = await resolveAndGuardChild(admin, code, { relationship });
  if (!childGuard.studentId) {
    return NextResponse.json({ error: childGuard.error }, { status: childGuard.status ?? 404 });
  }

  const gapError = await validateParentSuppliedRecordGaps(admin, childGuard.studentId, {
    childGender,
    childAge,
    childDob,
  });
  if (gapError) {
    return NextResponse.json({ error: gapError }, { status: 400 });
  }

  const result = await completeParentClaim(admin, childGuard.studentId, {
    fullName,
    email,
    phone,
    relationship,
    childGender,
    childAge,
    childDob,
    whatsappOptIn,
  });

  if (!result.ok) {
    await recordParentClaimAudit(admin, {
      studentId: childGuard.studentId,
      parentId: profile.id,
      email,
      phone,
      action: 'completion_failed',
      note: `Signed-in parent sibling link did not complete: ${result.error}`,
      ip: getClientIp(request as any),
    });
    return NextResponse.json({ error: result.error }, { status: result.status ?? 500 });
  }

  await recordParentClaimAudit(admin, {
    studentId: childGuard.studentId,
    parentId: result.parentId ?? profile.id,
    email,
    phone,
    action: 'otp_verified',
    siblingsLinked: result.siblingsLinked ?? 0,
    note: `Signed-in parent (${fullName}, ${relationship}) linked child/sibling directly via RC code`,
    ip: getClientIp(request as any),
  });

  return NextResponse.json({
    success: true,
    childName: result.childName ?? null,
    accountCreated: false,
    siblingsLinked: result.siblingsLinked ?? 0,
    siblingNames: result.siblingNames ?? [],
    credentials: result.credentials ?? null,
    enrichment: result.enrichment ?? null,
  });
}
