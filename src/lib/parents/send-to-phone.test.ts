import { afterEach, describe, expect, it, vi } from 'vitest';
import { isApplePhone, sendContactsToPhone } from './send-to-phone';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X)';
afterEach(() => vi.unstubAllGlobals());

describe('contacts on an iPhone', () => {
  it('knows an iPhone and an iPad', () => {
    expect(isApplePhone({ userAgent: IPHONE })).toBe(true);
    expect(isApplePhone({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true);
    expect(isApplePhone({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 0 })).toBe(false);
    expect(isApplePhone({ userAgent: 'Mozilla/5.0 (Linux; Android 14)' })).toBe(false);
  });
  it('opens the share window with one file', async () => {
    const share = vi.fn(async (_: { files: File[] }) => undefined);
    vi.stubGlobal('navigator', { userAgent: IPHONE, canShare: () => true, share });
    expect(await sendContactsToPhone('BEGIN:VCARD', 'REG B4-6')).toBe(true);
    expect(share.mock.calls[0][0].files[0].name).toBe('REG-B4-6.vcf');
  });
  it('says nothing was saved when the person closes it', async () => {
    vi.stubGlobal('navigator', { userAgent: IPHONE, canShare: () => true, share: async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }); } });
    expect(await sendContactsToPhone('x', 'y')).toBe(false);
  });
});
