import { describe, expect, it } from 'vitest';
import { unstable_doesMiddlewareMatch as passes } from 'next/experimental/testing/server';
import { config } from '@/proxy';

const at = (url: string) => passes({ config, nextConfig: {}, url });
describe('uploads over 10 MB', () => {
  it('do not pass the front gate, which would cut them', () => {
    for (const url of ['/api/schools/11111111-1111-4111-8111-111111111111/gallery', '/api/showcase/post-all', '/api/content-library/upload', '/api/crm/attachments', '/api/ai/stt']) expect(at(url), url).toBe(false);
  });
  it('leaves every page and other route guarded as before', () => {
    for (const url of ['/', '/login', '/dashboard', '/dashboard/showcase', '/api/showcase/post', '/api/schools/1', '/api/files/upload']) expect(at(url), url).toBe(true);
  });
});
