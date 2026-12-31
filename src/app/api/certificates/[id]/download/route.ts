import { NextRequest, NextResponse } from 'next/server';
import { isId } from '@/lib/academic/own-plan';
import { properName } from '@/lib/certificates/certificate';
import { certificatePdf, openPaper } from '@/lib/certificates/server';
import { signedIn } from '@/lib/server/showcase-access';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

/** GET the certificate as a PDF, for the learner, their parent, their teacher, their school and the office. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await signedIn();
    if (!me) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    const { id } = await params;
    const paper = isId(id) ? await openPaper(createAdminClient(), me, id) : null;
    if (!paper) return NextResponse.json({ error: 'This certificate was not found.' }, { status: 404 });
    const file = `Certificate ${properName(paper.name)}`.normalize('NFD').replace(/[^\w -]/g, '').replace(/\s+/g, '-');
    return new NextResponse(new Uint8Array(await certificatePdf(paper)), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${file}.pdf"`, 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('[certificates] pdf', error);
    return NextResponse.json({ error: 'The certificate could not be made. Please try again.' }, { status: 500 });
  }
}
