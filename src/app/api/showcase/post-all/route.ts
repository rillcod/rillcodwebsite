import { NextRequest, NextResponse } from 'next/server';
import { isId } from '@/lib/academic/own-plan';
import { logAudit } from '@/lib/audit/log';
import { clipIn } from '@/lib/lab/site';
import { r2SignedUrl } from '@/lib/r2/client';
import { hidePlace } from '@/lib/schools/clean-media';
import { signedIn } from '@/lib/server/showcase-access';
import { PLACES, type Place } from '@/lib/showcase/posts';
import { BufferProblem, connected, giveFile, giveLink, hasBuffer, howIsIt, postNow, type Media } from '@/lib/social/buffer';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const MB = 1024 * 1024;
/** What may be posted, and the most it may weigh. Videos have the same limit as on the Showcase. */
const FILES: Record<string, { kind: Media['kind']; ending: string; most: number }> = {
  'image/jpeg': { kind: 'image', ending: 'jpg', most: 8 * MB }, 'video/mp4': { kind: 'video', ending: 'mp4', most: 60 * MB },
  'video/quicktime': { kind: 'video', ending: 'mov', most: 60 * MB }, 'video/webm': { kind: 'video', ending: 'webm', most: 60 * MB },
};

async function refused() {
  const me = await signedIn();
  if (!me) return { me: null, no: reply({ error: 'Please sign in.' }, 401) };
  if (me.role !== 'admin') return { me: null, no: reply({ error: 'Only the office can post to our pages.' }, 403) };
  return { me, no: null };
}
const failed = (error: unknown) => {
  if (error instanceof BufferProblem) return reply({ error: error.message }, 502);
  console.error('[post to all]', error);
  return reply({ error: 'Buffer could not be reached. Please try again.' }, 502);
};

/** GET — the pages we can post to by ourselves. GET ?id=<post> — whether that post went out. */
export async function GET(req: NextRequest) {
  try {
    const { no } = await refused();
    if (no) return no;
    if (!hasBuffer()) return reply({ data: { pages: [] } });
    const id = req.nextUrl.searchParams.get('id');
    if (id) return /^[\w-]{6,64}$/.test(id) ? reply({ data: await howIsIt(id) }) : reply({ error: 'Which post?' }, 400);
    const to = await connected();
    return reply({ data: { pages: (to?.pages ?? []).map(({ place, name }) => ({ place, name })) } });
  } catch (error) { return failed(error); }
}

/** A class video that is already online, so its parents were asked. */
async function onlineVideo(db: any, item: string, organization: string): Promise<Media | null> {
  const { data, error } = await db.from('showcase_items').select('file_url, is_published').eq('id', item).maybeSingle();
  if (error) throw error;
  const clip = data?.is_published ? clipIn(data.file_url) : null;
  if (clip?.kind !== 'video') return null;
  const { data: held, error: heldError } = await db.from('school_gallery_media').select('r2_key').eq('id', clip.id).maybeSingle();
  if (heldError) throw heldError;
  if (!held?.r2_key) return null;
  const ending = String(held.r2_key).match(/\.(mp4|mov|m4v|webm)$/i)?.[1]?.toLowerCase() ?? 'mp4';
  return { id: await giveLink(organization, await r2SignedUrl(held.r2_key, 600), `rillcod-video.${ending}`), kind: 'video' };
}

/**
 * POST the words for each place with one of: `file` (a picture or video), `item` (a class video that is online) or
 * `held` (what Buffer kept from the last try, so a video is not sent up twice).
 * It goes out at once, so a person must have pressed the button.
 */
export async function POST(req: NextRequest) {
  try {
    const { me, no } = await refused();
    if (no) return no;
    const form = await req.formData().catch(() => null);
    const file = form?.get('file'), item = form?.get('item');
    const held = String(form?.get('held') ?? '').match(/^(image|video):([\w-]{6,64})$/);
    const sort = file instanceof File ? FILES[file.type.split(';')[0]] : null;
    if (!held && !isId(item)) {
      if (!(file instanceof File) || !file.size || !sort) return reply({ error: 'Choose a photo, or an MP4 or MOV video.' }, 400);
      if (file.size > sort.most) return reply({ error: `This is too big. The most is ${sort.most / MB} MB.` }, 413);
    }
    let typed: Record<string, unknown> = {};
    try { typed = JSON.parse(String(form?.get('words') ?? '')) ?? {}; } catch { /* refused below */ }
    const words = Object.fromEntries(PLACES.filter((place) => typeof typed[place] === 'string' && (typed[place] as string).trim()).map((place) => [place, typed[place] as string])) as Partial<Record<Place, string>>;
    if (!Object.keys(words).length) return reply({ error: 'There are no words to post.' }, 400);
    const to = await connected();
    if (!to?.pages.length) return reply({ error: 'No page is joined in Buffer yet.' }, 409);
    if (!to.pages.some((page) => words[page.place])) return reply({ error: 'None of these pages is joined in Buffer.' }, 409);
    const db = createAdminClient() as any;
    // Where a video was filmed is never sent out. A picture is drawn afresh, so it holds no place.
    const own = async () => { const raw = Buffer.from(await (file as File).arrayBuffer()); return sort!.kind === 'video' ? hidePlace(raw) : raw; };
    const media: Media | null = held ? { kind: held[1] as Media['kind'], id: held[2] }
      : isId(item) ? await onlineVideo(db, item, to.organization)
      : { kind: sort!.kind, id: await giveFile(to.organization, await own(), `rillcod-post.${sort!.ending}`) };
    if (!media) return reply({ error: 'This video is not online on the Showcase.' }, 409);
    const results = await postNow(to, words, media);
    const out = results.filter((one) => one.id).map((one) => one.place);
    if (out.length) await logAudit(db, { action: 'social_post_sent', actorId: me!.id, resourceType: 'social_post', resourceId: results.find((one) => one.id)!.id!, newValue: `Posted to ${out.join(', ')}`, newValues: { results }, request: req }).catch((error) => console.error('[post to all] audit', error));
    return reply({ data: { results, held: `${media.kind}:${media.id}` } });
  } catch (error) { return failed(error); }
}
