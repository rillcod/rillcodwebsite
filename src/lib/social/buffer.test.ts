import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connected, giveFile, giveLink, howIsIt, postNow, usable } from './buffer';

const channel = (service: string, extra = {}) => ({ id: `id-${service}`, name: 'rillcod', displayName: null, service, type: 'page', isDisconnected: false, isLocked: false, ...extra });
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const to = { organization: 'org', pages: usable([channel('twitter'), channel('tiktok'), channel('linkedin')]) };
const bytes = new Uint8Array([1, 2, 3]);
const picture = { id: 'pic', kind: 'image' as const };

describe('posting through Buffer', () => {
  beforeEach(() => vi.stubEnv('BUFFER_API_KEY', 'test-key'));
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('uses only pages it can really post to, one for each place', () => {
    expect(usable([channel('twitter'), channel('twitter', { id: 'second' }), channel('tiktok', { isDisconnected: true }), channel('linkedin', { isLocked: true }), channel('instagram', { type: 'profile' }), channel('facebook', { type: 'group' }), channel('youtube')])).toEqual([{ place: 'x', id: 'id-twitter', name: 'rillcod' }]);
  });
  it('asks nothing without a key', async () => {
    vi.stubEnv('BUFFER_API_KEY', '');
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    expect(await connected()).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('sends the words and picture, and one page failing does not stop the others', async () => {
    const calls: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
      const { input } = JSON.parse(init.body).variables; calls.push(input);
      if (input.channelId === 'id-tiktok') throw new TypeError('lost');
      return answer({ data: { createPost: input.channelId === 'id-linkedin' ? { message: 'Page needs joining again.' } : { post: { id: 'p1' } } } });
    }));
    const results = await postNow(to, { x: 'Hello', tiktok: 'Hello there', linkedin: 'Hello all' }, picture);
    expect(calls).toContainEqual({ text: 'Hello', channelId: 'id-twitter', schedulingType: 'automatic', mode: 'shareNow', assets: [{ image: { id: 'pic' } }] });
    expect(results.find((one) => one.place === 'x')).toEqual({ place: 'x', id: 'p1', problem: null });
    expect(results.find((one) => one.place === 'linkedin')?.problem).toBe('Page needs joining again.');
    expect(results.find((one) => one.place === 'tiktok')?.problem).toContain('Look at the page before you try again');
  });
  it('sends a video, and tells TikTok it is about our own work', async () => {
    const inputs: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => { inputs.push(JSON.parse(init.body).variables.input); return answer({ data: { createPost: { post: { id: 'p1' } } } }); }));
    await postNow(to, { tiktok: 'Our class' }, { id: 'clip', kind: 'video' });
    expect(inputs).toEqual([{ text: 'Our class', channelId: 'id-tiktok', schedulingType: 'automatic', mode: 'shareNow', assets: [{ video: { id: 'clip' } }], metadata: { tiktok: { isBrandOrganic: true } } }]);
  });
  it('waits for a video that is still on its way', async () => {
    vi.useFakeTimers();
    const states = ['processing', 'ready'];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.includes('uploads') ? answer({ id: 'clip', status: 'processing' }, 202) : answer({ data: { assets: { edges: [{ node: { status: states.shift() } }] } } }))));
    const given = giveLink('org', 'https://files.test/v.mp4', 'v.mp4');
    await vi.runAllTimersAsync();
    expect(await given).toBe('clip');
    expect(states).toEqual([]);
    vi.useRealTimers();
  });
  it('says why a file was refused, and never posts words that are too long', async () => {
    const fetch = vi.fn(async () => answer({ error: 'no' }, 403)); vi.stubGlobal('fetch', fetch);
    await expect(giveFile('org', bytes, 'a.jpg')).rejects.toThrow('permission');
    fetch.mockImplementation(async () => answer({ error: 'This file is damaged.' }, 422));
    await expect(giveFile('org', bytes, 'a.mp4')).rejects.toThrow('This file is damaged.');
    expect(await postNow(to, { x: 'a'.repeat(300) }, picture)).toEqual([{ place: 'x', id: null, problem: 'The words are too long.' }]);
  });
  it('says plainly whether it went out', async () => {
    const say = (post: unknown) => vi.stubGlobal('fetch', vi.fn(async () => answer({ data: { post } })));
    say({ status: 'sent', externalLink: 'https://x.com/p/1', error: null });
    expect(await howIsIt('p1')).toEqual({ state: 'posted', link: 'https://x.com/p/1', problem: null });
    say({ status: 'error', externalLink: null, error: { message: 'Sign in again.' } });
    expect(await howIsIt('p1')).toEqual({ state: 'failed', link: null, problem: 'Sign in again.' });
    say({ status: 'sending', externalLink: null, error: null });
    expect((await howIsIt('p1')).state).toBe('going');
  });
});
