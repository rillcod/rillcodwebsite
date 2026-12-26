import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import sharp from 'sharp';
import { pictureKey } from '@/lib/lab/site';
import { r2Upload } from '@/lib/r2/client';
import { createClient } from '@/lib/supabase/server';
import { checkCustomRateLimit } from '@/proxies/rateLimit.proxy';

export const dynamic = 'force-dynamic';

/** POST a picture for a learner's web page. It is made small, and where it was taken is removed. */
export async function POST(req: NextRequest) {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
  try {
    await checkCustomRateLimit({ key: `site-picture:${user.id}`, max: 60, window: 3600 });
  } catch {
    return NextResponse.json({ error: 'That is a lot of pictures. Please wait a little.' }, { status: 429 });
  }
  const file = (await req.formData().catch(() => null))?.get('file');
  if (!(file instanceof Blob) || !file.size) return NextResponse.json({ error: 'Choose a picture.' }, { status: 400 });
  if (file.size > 10 * 1024 * 1024) return NextResponse.json({ error: 'That picture is too big. Choose one under 10 MB.' }, { status: 400 });
  let small: Buffer;
  try {
    small = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 50_000_000 }).rotate().resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
  } catch {
    return NextResponse.json({ error: 'That file is not a picture we can use. Try a JPG or PNG.' }, { status: 400 });
  }
  try {
    const name = `${randomUUID()}.webp`;
    await r2Upload(pictureKey(name), small, 'image/webp');
    return NextResponse.json({ data: { url: `/api/lab/pictures/${name}` } });
  } catch (error) {
    console.error('[site picture]', error);
    return NextResponse.json({ error: 'The picture could not be saved. Please try again.' }, { status: 500 });
  }
}
