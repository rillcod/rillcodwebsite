import { NextRequest, NextResponse } from 'next/server';
import { isId } from '@/lib/academic/own-plan';
import { logAudit } from '@/lib/audit/log';
import { signedIn } from '@/lib/server/showcase-access';
import { createAdminClient } from '@/lib/supabase/admin';

/** DELETE takes a certificate back. The record stays, so the public check can say it was withdrawn. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await signedIn();
  if (!me) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
  if (me.role !== 'admin') return NextResponse.json({ error: 'Only the office takes a certificate back.' }, { status: 403 });
  const { id } = await params;
  if (!isId(id)) return NextResponse.json({ error: 'Which certificate?' }, { status: 400 });
  const db = createAdminClient() as any;
  const { data, error } = await db.from('certificates').update({ completion_status: 'revoked' }).eq('id', id).neq('completion_status', 'revoked').select('id');
  if (error) { console.error('[certificates] take back', error); return NextResponse.json({ error: 'It was not taken back. Please try again.' }, { status: 500 }); }
  if (!data.length) return NextResponse.json({ error: 'This certificate was already taken back.' }, { status: 404 });
  await logAudit(db, { action: 'certificate.revoked', actorId: me.id, resourceType: 'certificate', resourceId: id, request: req as any }).catch((cause: unknown) => console.error('[certificates] audit', cause));
  return NextResponse.json({ data: { id } });
}
