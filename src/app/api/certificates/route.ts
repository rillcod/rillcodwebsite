import { NextRequest, NextResponse } from 'next/server';
import { isId } from '@/lib/academic/own-plan';
import type { Shows } from '@/lib/certificates/certificate';
import { approve, familyPapers, saveShows, termPapers } from '@/lib/certificates/server';
import { signedIn } from '@/lib/server/showcase-access';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** GET: a family's certificates, or for staff one ended term (?term=) with each class. */
export async function GET(req: NextRequest) {
  try {
    const me = await signedIn();
    if (!me) return reply({ error: 'Please sign in.' }, 401);
    const db = createAdminClient() as any;
    if (me.role === 'student' || me.role === 'parent') return reply({ data: { papers: await familyPapers(db, me) } });
    if (!['admin', 'teacher', 'school'].includes(me.role)) return reply({ error: 'Certificates are not open for this account.' }, 403);
    return reply({ data: await termPapers(db, me, req.nextUrl.searchParams.get('term')) });
  } catch (error) {
    console.error('[certificates]', error);
    return reply({ error: 'Certificates did not open. Please try again.' }, 500);
  }
}

/** POST { reports }: the office gives certificates for these results. */
export async function POST(req: NextRequest) {
  try {
    const me = await signedIn();
    if (!me) return reply({ error: 'Please sign in.' }, 401);
    if (me.role !== 'admin') return reply({ error: 'Only the office approves certificates.' }, 403);
    const { reports } = await req.json().catch(() => ({}));
    if (!Array.isArray(reports) || !reports.length || reports.length > 300 || !reports.every(isId)) return reply({ error: 'Choose a class first.' }, 400);
    return reply({ data: await approve(createAdminClient(), me.id, reports, req) });
  } catch (error) {
    console.error('[certificates] approve', error);
    return reply({ error: 'The certificates were not given. Please try again.' }, 500);
  }
}

/** PUT { school, special }: what every certificate shows beside the programme and the course. */
export async function PUT(req: NextRequest) {
  try {
    const me = await signedIn();
    if (!me) return reply({ error: 'Please sign in.' }, 401);
    if (me.role !== 'admin') return reply({ error: 'Only the office changes the certificate.' }, 403);
    const asked = await req.json().catch(() => ({}));
    const right = (['school', 'special'] as const).every((kind) => typeof asked?.[kind]?.grade === 'boolean' && typeof asked[kind].section === 'boolean');
    if (!right) return reply({ error: 'Choose what to show first.' }, 400);
    return reply({ data: await saveShows(createAdminClient(), me.id, asked as Shows) });
  } catch (error) {
    console.error('[certificates] shows', error);
    return reply({ error: 'That was not saved. Please try again.' }, 500);
  }
}
