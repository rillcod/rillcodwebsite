import { NextResponse } from 'next/server';
import { whenDone } from '@/lib/certificates/certificate';
import { createAdminClient } from '@/lib/supabase/admin';
import { checkCustomRateLimit, getClientIp } from '@/proxies/rateLimit.proxy';
import { RateLimitError } from '@/lib/errors';

/**
 * Public certificate verify — service-role lookup by verification code.
 * Certificates RLS no longer allows anon table-wide SELECT.
 */
export async function GET(request: Request) {
  try {
    await checkCustomRateLimit({ key: `public-certificate-verify:${getClientIp(request as any)}`, max: 20, window: 60 });
  } catch (err) {
    if (err instanceof RateLimitError) {
      return NextResponse.json(
        { error: 'Too many verification attempts. Please wait before trying again.', retryAfter: (err as any).retryAfter ?? 60 },
        { status: 429 },
      );
    }
  }

  const code = new URL(request.url).searchParams.get('code')?.trim().toUpperCase();
  if (!code) return NextResponse.json({ found: false, reason: 'missing_code' }, { status: 400 });
  if (!/^[A-Z0-9_-]{6,80}$/.test(code)) {
    return NextResponse.json({ found: false, reason: 'invalid_code' }, { status: 404 });
  }

  const admin = createAdminClient() as any;
  const { data: certificate, error } = await admin
    .from('certificates')
    .select('id, certificate_number, verification_code, issued_date, completion_status, metadata, eligibility_snapshot, portal_users!certificates_portal_user_id_fkey(full_name), courses(title, programs(name))')
    .eq('verification_code', code)
    .maybeSingle();

  if (error) {
    console.error('[verify certificate]', error);
    return NextResponse.json({ error: 'The check did not work. Please try again.' }, { status: 500 });
  }
  if (!certificate || (certificate.completion_status !== 'revoked' && certificate.metadata?.is_published !== true)) return NextResponse.json({ found: false, reason: 'notfound' }, { status: 404 });

  const said = certificate.eligibility_snapshot ?? {};
  return NextResponse.json({
    found: true,
    certificate: {
      // A paper copy outlives our record, so a scan must say when it was taken back.
      withdrawn: certificate.completion_status === 'revoked',
      name: certificate.portal_users?.full_name ?? null, course: certificate.courses?.title ?? null, programme: certificate.courses?.programs?.name ?? null, part: Number(said.course_part) || null,
      term: whenDone(said), school: /^online school$/i.test(said.school ?? '') ? null : said.school ?? null,
      number: certificate.certificate_number, code: certificate.verification_code, date: certificate.issued_date,
    },
  }, { headers: { 'Cache-Control': 'no-store' } });
}
