import { NextRequest, NextResponse } from 'next/server';
import { loadPhoneContacts, rememberSaved } from '@/lib/parents/load-phone-contacts';
import { contactFile, readyForPhone } from '@/lib/parents/phone-contacts';
import { readPhoneLink } from '@/lib/practice/link';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
const HEAD = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' };
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: HEAD });

/** The link names one member of staff. It opens nothing more than that person can open now, and stops with their account. */
async function open(token: string) {
  const said = readPhoneLink(token);
  if (!said) return null;
  const db = createAdminClient() as any;
  const { data: me } = await db.from('portal_users').select('id, role, school_id, is_active, is_deleted').eq('id', said.ownerId).maybeSingle();
  if (!me || me.is_active === false || me.is_deleted || !['admin', 'teacher', 'school'].includes(me.role)) return null;
  const book = await loadPhoneContacts(db, me, said);
  return { db, me, book, list: book.contacts.filter(readyForPhone) };
}
type Params = { params: Promise<{ token: string }> };
const OLD = 'This code is too old. Make a new one on the computer.';

/** GET: how many there are and a few names. GET ?file=1: the contact file itself. Reading never marks anybody as saved. */
export async function GET(req: NextRequest, { params }: Params) {
  try {
    const found = await open((await params).token);
    if (!found) return reply({ error: OLD }, 410);
    const { list, book } = found;
    if (req.nextUrl.searchParams.has('file')) return new NextResponse(contactFile(list), { headers: { ...HEAD, 'Content-Type': 'text/vcard; charset=utf-8', 'Content-Disposition': 'inline; filename="Rillcod-parents.vcf"' } });
    return reply({ count: list.length, names: list.slice(0, 4).map((c) => c.name), place: book.place?.name ?? null, code: book.place?.code ?? null });
  } catch (error) {
    console.error('[phone-file] read', error);
    return reply({ error: 'The list could not be opened. Please try again.' }, 500);
  }
}

/** POST: the person says the parents are on the phone, so they are not offered again. */
export async function POST(_req: NextRequest, { params }: Params) {
  try {
    const found = await open((await params).token);
    if (!found) return reply({ error: OLD }, 410);
    return reply({ saved: await rememberSaved(found.db, found.me, found.book, found.list.map((c) => c.phone)) });
  } catch (error) {
    console.error('[phone-file] saved', error);
    return reply({ error: 'It was not saved. Please try again.' }, 500);
  }
}
