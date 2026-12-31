import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { brandContact } from '@/config/brand';
import { isId } from '@/lib/academic/own-plan';
import { requireActiveParent } from '@/lib/parents/access';
import { getParentLinkScope } from '@/lib/parents/links';
import { madeBy, SHARE_DAYS } from '@/lib/portfolio/made';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const address = (token: string) => `${brandContact.siteUrl}/portfolio/${token}`;

/** A child's work is private. Only a parent joined to that child may see this, share it or stop sharing it. */
async function parentOf(child: unknown) {
  const db = createAdminClient();
  const guard = await requireActiveParent(await createClient(), db);
  if (!guard.ok) return { refused: reply({ error: guard.code === 'parent_required' ? 'Only a parent can share a child’s work.' : guard.error }, guard.status) };
  const { studentUserIds } = await getParentLinkScope(db, { id: guard.profile.id, email: guard.profile.email });
  if (!isId(child) || !studentUserIds.includes(child)) return { refused: reply({ error: 'This child is not joined to your account.' }, 403) };
  return { db, child, parent: guard.profile.id };
}

/** GET ?child=<portal id> — what this child made, and the link if a parent has one open. */
export async function GET(req: NextRequest) {
  try {
    const { refused, db, child } = await parentOf(req.nextUrl.searchParams.get('child'));
    if (refused) return refused;
    const [made, { data: share, error }] = await Promise.all([madeBy(db, child!), db.from('portfolio_shares').select('token, expires_at').eq('student_id', child).maybeSingle()]);
    if (error) throw error;
    return reply({ data: { made, share: share && new Date(share.expires_at) > new Date() ? { url: address(share.token), until: share.expires_at } : null } });
  } catch (error) {
    console.error('[child work]', error);
    return reply({ error: 'Your child’s work could not be opened. Please try again.' }, 500);
  }
}

/** POST { child, agreed: true } — make a link. A new link always replaces the old one. */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { refused, db, child, parent } = await parentOf(body.child);
    if (refused) return refused;
    if (body.agreed !== true) return reply({ error: 'Please confirm that you agree to share it.' }, 400);
    const row = { student_id: child, token: randomUUID(), agreed_by: parent, agreed_at: new Date().toISOString(), expires_at: new Date(Date.now() + SHARE_DAYS * 86_400_000).toISOString() };
    const { error } = await db.from('portfolio_shares').upsert(row, { onConflict: 'student_id' });
    if (error) throw error;
    return reply({ data: { share: { url: address(row.token), until: row.expires_at } } });
  } catch (error) {
    console.error('[child work share]', error);
    return reply({ error: 'The link could not be made. Please try again.' }, 500);
  }
}

/** DELETE ?child= — the link stops opening at once. */
export async function DELETE(req: NextRequest) {
  try {
    const { refused, db, child } = await parentOf(req.nextUrl.searchParams.get('child'));
    if (refused) return refused;
    const { error } = await db.from('portfolio_shares').delete().eq('student_id', child);
    if (error) throw error;
    return reply({ data: { share: null } });
  } catch (error) {
    console.error('[child work stop]', error);
    return reply({ error: 'The link is still open. Please try again.' }, 500);
  }
}
