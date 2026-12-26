import { NextRequest, NextResponse } from 'next/server';
import { isId } from '@/lib/academic/own-plan';
import { clipIn } from '@/lib/lab/site';
import { r2SignedUrl } from '@/lib/r2/client';
import { classOf, manages, maySee, signedIn, type Entry } from '@/lib/server/showcase-access';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
const none = () => NextResponse.json({ error: 'Not found.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });

/**
 * GET the photo or video of a class post. Anyone may see it while it is on the website, and only the
 * class and its school otherwise. Asked every time, so taking a post down works at once.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!isId(id)) return none();
    const db = createAdminClient() as any;
    const { data: entry, error } = await db.from('showcase_items').select('file_url, item_type, is_published, school_id, class_id, portal_users!showcase_items_student_id_fkey(class_id)').eq('id', id).maybeSingle();
    if (error) throw error;
    const clip = clipIn(entry?.file_url);
    if (!clip) return none();
    if (!entry.is_published) {
      const me = await signedIn();
      if (!me || !(maySee(me, entry as Entry) || (await manages(db, me))(classOf(entry)))) return none();
    }
    const { data: media, error: mediaError } = await db.from('school_gallery_media').select('r2_key').eq('id', clip.id).maybeSingle();
    if (mediaError) throw mediaError;
    if (!media?.r2_key) return none();
    return NextResponse.redirect(await r2SignedUrl(media.r2_key, 900), { status: 302, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[showcase media]', error);
    return NextResponse.json({ error: 'This could not be opened. Please try again.' }, { status: 500 });
  }
}
