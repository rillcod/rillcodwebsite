import { NextResponse } from 'next/server';
import { PICTURE_NAME, pictureKey } from '@/lib/lab/site';
import { r2SignedUrl } from '@/lib/r2/client';

/** A picture on a learner's web page. No sign-in, because parents open the page from a link. */
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!PICTURE_NAME.test(name)) return new NextResponse(null, { status: 404 });
  const found = await fetch(await r2SignedUrl(pictureKey(name), 60), { cache: 'no-store' }).catch(() => null);
  if (!found?.ok || !found.body) return new NextResponse(null, { status: 404 });
  return new NextResponse(found.body, { headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'cross-origin' } });
}
