import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchJsonWithTimeout } from './async-timeout';

const fallback = { data: [] as number[], error: 'Timed out.' };
const answer = (body: unknown, status = 200) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })));

describe('fetchJsonWithTimeout', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('does not call a good answer a failure', async () => {
    answer({ data: [1, 2] });
    const result = await fetchJsonWithTimeout('/api/x', fallback, 'x');
    expect(result.data).toEqual([1, 2]);
    expect(result.error).toBeUndefined();
  });

  it('keeps the error text when the call failed', async () => {
    answer({ data: [1] }, 500);
    expect(await fetchJsonWithTimeout('/api/x', fallback, 'x')).toEqual(fallback);
  });
});
