import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveStudentFromCode } from '@/lib/parent-claim/resolve';
import { confirmParentNumber } from '@/lib/parent-claim/confirm-number';
import { isValidParentPhone, PARENT_PHONE_REQUIRED_MSG } from '@/lib/parents/contact';
import { checkCustomRateLimit, getClientIp } from '@/proxies/rateLimit.proxy';
import { RateLimitError } from '@/lib/errors';

export const dynamic = 'force-dynamic';

/**
 * POST /api/parent-claim/number { code, phone }
 * First step of the parent details: a parent we already know is linked here and is
 * asked nothing more. Everyone else goes on to give their name and email once.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const code = String(body.code ?? '').trim().toUpperCase();
  const phone = String(body.phone ?? '').trim();
  if (!code) return NextResponse.json({ error: 'Missing code' }, { status: 400 });
  if (!isValidParentPhone(phone)) return NextResponse.json({ error: PARENT_PHONE_REQUIRED_MSG }, { status: 400 });

  const admin = createAdminClient();
  try {
    await checkCustomRateLimit({ key: `parent-number:${getClientIp(request as any)}`, max: 8, window: 60 });
    const studentId = await resolveStudentFromCode(admin, code);
    if (!studentId) return NextResponse.json({ error: 'No learner matches this number. Check the card.' }, { status: 404 });
    // Numbers must not be guessable for one child, even from many connections.
    await checkCustomRateLimit({ key: `parent-number-child:${studentId}`, max: 12, window: 3600 });

    const { linked, onFile } = await confirmParentNumber(admin, studentId, phone);
    if (!linked) return NextResponse.json({ linked: false, onFile });
    return NextResponse.json({
      linked: true,
      onFile,
      childName: linked.childName ?? null,
      accountCreated: !!linked.accountCreated,
      siblingsLinked: linked.siblingsLinked ?? 0,
      siblingNames: linked.siblingNames ?? [],
      credentials: linked.credentials ?? null,
    });
  } catch (err) {
    if (err instanceof RateLimitError) {
      return NextResponse.json({ error: 'Too many tries. Please wait a little and try again.' }, { status: 429 });
    }
    // A problem here must never stop a parent: they simply fill in the full form.
    console.error('[parent-claim/number] check failed:', err);
    return NextResponse.json({ linked: false, onFile: false });
  }
}
