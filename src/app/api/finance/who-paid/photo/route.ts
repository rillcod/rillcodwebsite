import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getCallerSchoolIds } from '@/lib/auth/school-scope';
import { requireBillingDocsCaller } from '@/lib/billing/docs-auth';
import { MOST_BYTES, receiptPhotoKey, schoolOfPhoto } from '@/lib/finance/receipt-photo';
import { r2SignedUrl, r2Upload } from '@/lib/r2/client';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function allowed(schoolId: string | null, write: boolean) {
  const caller = await requireBillingDocsCaller();
  if (!caller || !schoolId || (write && caller.role === 'school')) return false;
  const scope = await getCallerSchoolIds(caller);
  return scope.unrestricted || scope.schoolIds.includes(schoolId);
}

/** GET ?key= — opens a receipt photo for the people of that school. */
export async function GET(req: NextRequest) {
  const key = req.nextUrl.searchParams.get('key') ?? '';
  if (!(await allowed(schoolOfPhoto(key), false))) return reply({ error: 'Not found.' }, 404);
  try {
    return NextResponse.redirect(await r2SignedUrl(key, 600), { status: 302, headers: { 'Cache-Control': 'no-store' } });
  } catch (cause) {
    console.error('[receipt photo]', cause);
    return reply({ error: 'The photo could not be opened. Please try again.' }, 500);
  }
}

/** POST form { school, file } — keeps a photo of a paper receipt and gives back its key. */
export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  const school = String(form?.get('school') ?? ''), file = form?.get('file');
  if (!(await allowed(school, true))) return reply({ error: 'This school is not one of yours.' }, 403);
  if (!(file instanceof File)) return reply({ error: 'Please choose a photo.' }, 400);
  const key = receiptPhotoKey(school, randomUUID(), file.type);
  if (!key) return reply({ error: 'Please use a photo (JPG, PNG or WebP).' }, 400);
  if (file.size > MOST_BYTES) return reply({ error: 'This photo is too big. Please take it again.' }, 400);
  try {
    await r2Upload(key, Buffer.from(await file.arrayBuffer()), file.type, 'private, no-store');
    return reply({ data: { key } });
  } catch (cause) {
    console.error('[receipt photo]', cause);
    return reply({ error: 'The photo was not saved. Please try again.' }, 500);
  }
}
