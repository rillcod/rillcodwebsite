import { lettersIn, MOST, type Place } from '@/lib/showcase/posts';

/**
 * Buffer posts to our social media pages for us, on its free plan. The office connects the pages in
 * Buffer, so we never hold a social media password. Without BUFFER_API_KEY none of this shows.
 */
const API = 'https://api.buffer.com';
const UPLOADS = 'https://uploads.buffer.com/uploads';
/** A picture or video Buffer already holds. */
export type Media = { id: string; kind: 'image' | 'video' };
const SERVICES: Record<string, Place> = { tiktok: 'tiktok', instagram: 'instagram', facebook: 'facebook', twitter: 'x', threads: 'threads', linkedin: 'linkedin' };

export type AutoPage = { place: Place; name: string };
type Page = AutoPage & { id: string };
export type Connected = { organization: string; pages: Page[] };
export type Outcome = { place: Place; id: string | null; problem: string | null };
export type Sent = { state: 'going' | 'posted' | 'failed'; link: string | null; problem: string | null };

/** A problem the office can read and act on. */
export class BufferProblem extends Error {}
const key = () => process.env.BUFFER_API_KEY?.trim() || '';
export const hasBuffer = () => !!key();

async function ask<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(API, {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(25_000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key()}` }, body: JSON.stringify({ query, variables }),
  });
  if (res.status === 429) throw new BufferProblem('Buffer says we have asked too many times. Please wait and try again later.');
  if (res.status === 401 || res.status === 403) throw new BufferProblem('Buffer did not accept our key. Make a new one in Buffer.');
  const json = await res.json().catch(() => null) as { data?: T; errors?: Array<{ message?: string }> } | null;
  if (!res.ok || !json?.data || json.errors?.length) throw new Error(`Buffer: ${json?.errors?.[0]?.message ?? res.status}`);
  return json.data;
}

type Channel = { id: string; name: string; displayName: string | null; service: string; type: string; isDisconnected: boolean; isLocked: boolean };
/** The pages Buffer can post to by itself: joined, not locked, one for each place. */
export function usable(channels: Channel[]): Page[] {
  const pages: Page[] = [];
  for (const one of channels) {
    const place = SERVICES[one.service];
    if (!place || one.isDisconnected || one.isLocked || pages.some((page) => page.place === place)) continue;
    // Buffer can only send a reminder for these; it cannot post to them.
    if ((one.service === 'instagram' && one.type === 'profile') || (one.service === 'facebook' && one.type === 'group')) continue;
    pages.push({ place, id: one.id, name: one.displayName || one.name });
  }
  return pages;
}

export async function connected(): Promise<Connected | null> {
  if (!hasBuffer()) return null;
  const { account } = await ask<{ account: { organizations: Array<{ id: string }> } }>('query { account { organizations { id } } }');
  const organization = account.organizations[0]?.id;
  if (!organization) return null;
  const { channels } = await ask<{ channels: Channel[] }>('query Pages($id: OrganizationId!) { channels(input: { organizationId: $id }) { id name displayName service type isDisconnected isLocked } }', { id: organization });
  return { organization, pages: usable(channels) };
}

const REFUSED = 'Buffer did not take the picture or video, so nothing was posted. Please try again.';
async function taken(res: Response, organization: string): Promise<string> {
  if (res.status === 403) throw new BufferProblem('Our Buffer key may not send pictures and videos. Make a new key and tick every permission.');
  const json = await res.json().catch(() => null) as { id?: string; status?: string; error?: string } | null;
  if (!res.ok || !json?.id) throw new BufferProblem(json?.error ? `Buffer said: ${json.error} Nothing was posted.` : REFUSED);
  // A video can still be on its way to Buffer. It is asked about a few times, further apart each time.
  for (let turn = 0, state = json.status; state === 'processing'; turn += 1) {
    if (turn === 3) throw new BufferProblem('The video is taking too long, so nothing was posted. Please try again in a few minutes.');
    await new Promise((done) => setTimeout(done, 5000 * 2 ** turn));
    const { assets } = await ask<{ assets: { edges: Array<{ node: { status: string } }> } }>('query Ready($id: OrganizationId!, $ids: [AssetId!]!) { assets(input: { organizationId: $id, ids: $ids }) { edges { node { id status } } } }', { id: organization, ids: [json.id] });
    state = assets.edges[0]?.node.status;
    if (!state || state === 'failed') throw new BufferProblem(REFUSED);
  }
  return json.id;
}

/** Hands Buffer a file that is already on our website. Buffer fetches it itself. */
export async function giveLink(organization: string, url: string, name: string): Promise<string> {
  return taken(await fetch(`${UPLOADS}/url`, {
    method: 'POST', signal: AbortSignal.timeout(50_000), headers: { Authorization: `Bearer ${key()}`, 'Content-Type': 'application/json', Prefer: 'wait=40' },
    body: JSON.stringify({ url, metadata: { filename: name, organizationId: organization } }),
  }), organization);
}

/** Hands Buffer a file from the person's phone or computer. */
export async function giveFile(organization: string, file: Uint8Array, name: string): Promise<string> {
  const code = (words: string) => Buffer.from(words).toString('base64');
  const res = await fetch(UPLOADS, {
    method: 'POST', signal: AbortSignal.timeout(80_000), body: file as BodyInit,
    headers: {
      Authorization: `Bearer ${key()}`, 'Tus-Resumable': '1.0.0', 'Content-Type': 'application/offset+octet-stream', 'Upload-Length': String(file.byteLength),
      'Upload-Metadata': `filename ${code(name)},organizationId ${code(organization)}`,
    },
  });
  return taken(res, organization);
}

/** What a place needs beside the words and the picture. */
const extras = (place: Place) => (place === 'instagram' ? { instagram: { type: 'post', shouldShareToFeed: true } } : place === 'facebook' ? { facebook: { type: 'post' } }
  // TikTok asks a business to say when a post is about its own work. It shows a small label.
  : place === 'tiktok' ? { tiktok: { isBrandOrganic: true } } : undefined);

const CREATE = `mutation Post($input: CreatePostInput!) { createPost(input: $input) { __typename ... on PostActionSuccess { post { id } } ... on MutationError { message } } }`;

/** Posts at once to each page asked for. One page failing never stops the others. */
export async function postNow(to: Connected, words: Partial<Record<Place, string>>, media: Media): Promise<Outcome[]> {
  const wanted = to.pages.filter((page) => words[page.place]?.trim());
  return Promise.all(wanted.map(async ({ place, id }): Promise<Outcome> => {
    const text = words[place]!.trim();
    const most = MOST[place];
    if (most && lettersIn(text, place) > most) return { place, id: null, problem: 'The words are too long.' };
    try {
      const { createPost } = await ask<{ createPost: { post?: { id: string }; message?: string } }>(CREATE, { input: { text, channelId: id, schedulingType: 'automatic', mode: 'shareNow', assets: [{ [media.kind]: { id: media.id } }], ...(extras(place) ? { metadata: extras(place) } : {}) } });
      return createPost.post ? { place, id: createPost.post.id, problem: null } : { place, id: null, problem: createPost.message ?? 'Buffer refused it.' };
    } catch (error) {
      // No answer is not the same as no post, so the office looks before trying again.
      return { place, id: null, problem: error instanceof BufferProblem ? error.message : 'We did not hear back. Look at the page before you try again, so it is not posted twice.' };
    }
  }));
}

/** Whether a post really went out. */
export async function howIsIt(id: string): Promise<Sent> {
  const { post } = await ask<{ post: { status: string; externalLink: string | null; error: { message: string } | null } }>('query One($id: PostId!) { post(input: { id: $id }) { status externalLink error { message } } }', { id });
  if (post.status === 'sent') return { state: 'posted', link: /^https:\/\//.test(post.externalLink ?? '') ? post.externalLink : null, problem: null };
  if (post.status === 'error') return { state: 'failed', link: null, problem: post.error?.message ?? 'It was not posted.' };
  return { state: 'going', link: null, problem: null };
}
