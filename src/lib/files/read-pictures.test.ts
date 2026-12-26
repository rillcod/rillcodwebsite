import { afterEach, describe, expect, it, vi } from 'vitest';
import { readPictures, tidyLines } from './read-pictures';

const recognize = vi.fn(async (image: string) => ({ data: { text: `browser ${image}` } }));
vi.mock('tesseract.js', () => ({ createWorker: async () => ({ recognize, terminate: async () => undefined }) }));
afterEach(() => { vi.unstubAllGlobals(); recognize.mockClear(); });
const answer = (text: string | null) => (text ? { ok: true, json: async () => ({ data: { text } }) } : { ok: false });

describe('reading pictures of pages', () => {
  it('keeps the pages in order and skips an empty one', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string }) => answer(`read ${JSON.parse(init.body).image}`)));
    expect(await readPictures(3, async (at) => (at === 1 ? null : `p${at}`))).toEqual(['read p0', '', 'read p2']);
    expect(recognize).not.toHaveBeenCalled();
  });
  it('reads in the browser when the AI cannot, and stops asking after three failures', async () => {
    const fetch = vi.fn(async () => answer(null));
    vi.stubGlobal('fetch', fetch);
    const words = await readPictures(10, async (at) => `p${at}`);
    expect(words).toEqual(Array.from({ length: 10 }, (_, at) => `browser p${at}`));
    expect(fetch.mock.calls.length).toBeLessThanOrEqual(5);
  });
  it('keeps lines as lines', () => expect(tidyLines('Week 1   Tables \n\n\n\nWeek 2')).toBe('Week 1 Tables\n\nWeek 2'));
});
